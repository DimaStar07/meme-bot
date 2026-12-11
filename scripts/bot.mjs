// Core logic for the Telegram joke bot. No dependencies, Node.js 22+.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const STATE_PATH = join(ROOT, "state.json");

const RSS_URL = "https://www.anekdot.ru/rss/export_j.xml";
const MAIN_URL = "https://www.anekdot.ru/";
const TG_LIMIT = 4096;
const MAX_ATTEMPTS = 3;

// Mon..Sun, Moscow time is used to pick the theme.
// Keywords are stems of 4+ characters on purpose: shorter ones cause
// false positives ("цен" in "сцена", "пс" in "психолог").
export const THEMES = [
  {
    day: "Понедельник",
    label: "школа и учёба",
    keywords: ["школ", "урок", "учител", "класс", "домашк", "экзамен", "учеб", "дневник", "перемен", "контрольн", "универ", "студент", "сесси", "зачёт", "зачет", "парта", "парты"],
  },
  {
    day: "Вторник",
    label: "работа и начальник",
    keywords: ["работ", "начальник", "офис", "коллег", "зарплат", "собеседован", "отпуск", "увол", "босс", "дедлайн", "совещан", "бухгалтер", "карьер", "директор"],
  },
  {
    day: "Среда",
    label: "родители и семья",
    keywords: ["мама", "мамы", "маме", "мамин", "папа", "папы", "папе", "папин", "родител", "семьи", "семья", "семье", "семью", "бабушк", "дедушк", "брат", "сестр", "дочь", "жена", "супруг", "тёща", "теща", "свекров", "родствен"],
  },
  {
    day: "Четверг",
    label: "интернет и телефон",
    keywords: ["интернет", "телефон", "смартфон", "вайфай", "wi-fi", "соцсет", "телеграм", "instagram", "инстаграм", "тикток", "tiktok", "ютуб", "youtube", "гугл", "google", "приложен", "аккумулятор", "зарядк", "вконтакте"],
  },
  {
    day: "Пятница",
    label: "деньги",
    keywords: ["деньг", "рубл", "доллар", "кредит", "ипотек", "банк", "цена", "цены", "цене", "цену", "дорог", "дешев", "скидк", "налог", "кошел", "копилк", "богат", "бедн", "трат", "бюджет", "счёт", "счет"],
  },
  {
    day: "Суббота",
    label: "животные",
    keywords: ["кошк", "котён", "котен", "собак", "щен", "попугай", "животн", "звер", "птиц", "корм", "ветеринар", "крыс", "енот", "пингвин", "хомяк"],
  },
  {
    day: "Воскресенье",
    label: "выходные",
    keywords: ["выходн", "суббот", "воскрес", "отдых", "отпуск", "праздник", "вечеринк", "шашлык", "пикник", "каникул", "понедельник", "спать", "выспат", "диван", "сериал", "дача", "дачи", "даче", "дачу"],
  },
];

const ENTITIES = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
  "&#39;": "'",
  "&#34;": '"',
  "&nbsp;": " ",
  "&laquo;": "«",
  "&raquo;": "»",
  "&mdash;": "—",
  "&ndash;": "–",
  "&hellip;": "…",
};

// anekdot.ru sometimes serves the same text double-encoded ("&amp;quot;"),
// so decode until the string stops changing (max 3 passes).
export function decodeEntities(s) {
  let prev;
  let out = s;
  for (let i = 0; i < 3 && out !== prev; i++) {
    prev = out;
    out = out
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
      .replace(/&[a-z]+;|&#\d+;/gi, (m) => ENTITIES[m.toLowerCase()] ?? m);
  }
  return out;
}

export function stripHtml(s) {
  return decodeEntities(
    s
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function normalizeKey(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function textHash(text) {
  return createHash("sha256").update(normalizeKey(text)).digest("hex").slice(0, 24);
}

// A joke is political/risky if it mentions politics, war or state power.
// Deliberately narrow: everyday topics (boss, wife, mother-in-law, school,
// money, taxes, pensions) are NOT filtered. "сво" and "трамп" need word
// boundaries because they occur inside ordinary words ("свой", "трамплин").
const POLITICAL_PATTERNS = [
  /(?<![а-яёa-z])сво(?![а-яёa-z])/i,
  /(?<![а-яёa-z])путин/i,
  /навальн/i,
  /кремл/i,
  /госдум/i,
  /депутат/i,
  /президент/i,
  /власт(?:ь|и|ей|ям|ями|ях|ью)(?![а-яёa-z])/i,
  /правительств/i,
  /министр/i,
  /санкц/i,
  /мобилизац/i,
  /военкомат/i,
  /спецоперац/i,
  /украин/i,
  /киев/i,
  /зеленск/i,
  /байден/i,
  /трамп(?:а|у|ом|е)?(?![а-яёa-z])/i,
  /политик/i,
  /парламент/i,
  /выбор(?:ы|ах|ам|ами|ов)(?![а-яёa-z])/i,
  /оппозиц/i,
  /протест/i,
  /митинг/i,
  /инфляц/i,
];

export function isPolitical(text) {
  if (!text) return false;
  return POLITICAL_PATTERNS.some((re) => re.test(text));
}

// Truncate a RAW (not yet HTML-escaped) string.
export function truncate(text, limit = TG_LIMIT) {
  if (text.length <= limit) return text;
  return text.slice(0, limit - 1).replace(/\s+\S*$/, "") + "…";
}

// Build a message: truncate raw body first, then escape, then fit the
// result into the Telegram limit. Never cuts an HTML entity in half.
export function buildMessage(headerHtml, body, footerHtml = "", limit = TG_LIMIT) {
  let raw = body;
  for (let i = 0; i < 8; i++) {
    const msg = headerHtml + escapeHtml(raw) + footerHtml;
    if (msg.length <= limit) return msg;
    const over = msg.length - limit;
    raw = truncate(raw, Math.max(0, raw.length - over));
    if (raw.length === 0) break;
  }
  const fallback = headerHtml + footerHtml;
  return fallback.length <= limit ? fallback : truncate(fallback, limit);
}

async function fetchText(url, { timeout = 20000, attempts = 2 } = {}) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(url, {
        headers: { "user-agent": "Mozilla/5.0 (compatible; meme-bot/1.0)" },
        signal: AbortSignal.timeout(timeout),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      return new TextDecoder("utf-8").decode(buf);
    } catch (err) {
      lastErr = err;
      if (i < attempts) await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw lastErr;
}

function idFromGuid(guid) {
  const m = guid.match(/\/id\/(\d+)/) || guid.match(/(\d{5,})/);
  return m ? m[1] : null;
}

function isUsableJoke(text, { max = 700 } = {}) {
  if (!text || text.length < 20 || text.length > max) return false;
  if (!/[а-яё]/i.test(text)) return false;
  if (isPolitical(text)) return false;
  return true;
}

export async function fetchRss() {
  const xml = await fetchText(RSS_URL);
  const items = [];
  const re = /<item>([\s\S]*?)<\/item>/g;
  let m;
  while ((m = re.exec(xml))) {
    const block = m[1];
    const pick = (tag) => {
      const r = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
      return r ? r[1] : "";
    };
    const guid = decodeEntities(pick("guid"));
    const id = idFromGuid(guid);
    const raw = pick("description").replace(/^<!\[CDATA\[/, "").replace(/\]\]>$/, "");
    const text = stripHtml(raw);
    if (id && isUsableJoke(text)) items.push({ id, text, score: 0, source: "rss", link: guid });
  }
  return items;
}

export async function fetchMain() {
  const html = await fetchText(MAIN_URL);
  const chunks = html.split('<div class="topicbox"');
  const items = [];
  for (let i = 1; i < chunks.length; i++) {
    const chunk = chunks[i];
    const idm = chunk.match(/^ data-id="(\d+)"/);
    if (!idm) continue;
    const id = idm[1];
    const tm = chunk.match(/<div class="text">([\s\S]*?)<\/div>/);
    if (!tm) continue; // memes / pictures have no .text block
    if (/<img/i.test(tm[1])) continue;
    if (/class="next"/i.test(tm[1])) continue; // long story teaser, not a joke
    const text = stripHtml(tm[1]);
    if (/читать дальше/i.test(text)) continue;
    if (!isUsableJoke(text)) continue;
    const rm = chunk.match(/data-r="(\d+)(?:;\d+){0,3}"/);
    const score = rm ? parseInt(rm[1], 10) : 0;
    items.push({ id, text, score, source: "main", link: `https://www.anekdot.ru/id/${id}/` });
  }
  return items;
}

export async function collectJokes(log = () => {}) {
  const results = await Promise.allSettled([fetchMain(), fetchRss()]);
  let main = [];
  let rss = [];
  if (results[0].status === "fulfilled") main = results[0].value;
  else log(`[warn] main page unavailable: ${results[0].reason?.message || results[0].reason}`);
  if (results[1].status === "fulfilled") rss = results[1].value;
  else log(`[warn] RSS unavailable: ${results[1].reason?.message || results[1].reason}`);

  const seen = new Set();
  const all = [];
  for (const item of [...main, ...rss]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    all.push(item);
  }
  all.sort((a, b) => b.score - a.score);
  return all;
}

export function pickUnpublished(items, state) {
  const published = new Set(state.published_ids.map(String));
  const hashes = new Set(state.sent_hashes || []);
  return items.filter((it) => !published.has(String(it.id)) && !hashes.has(textHash(it.text)));
}

export function moscowWeekday(date = new Date()) {
  // Monday = 0 ... Sunday = 6 (THEMES index order).
  const wd = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Moscow", weekday: "short" }).format(date);
  return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(wd);
}

function themeFor(date) {
  return THEMES[moscowWeekday(date)];
}

function matchesTheme(text, theme) {
  const lower = text.toLowerCase();
  return theme.keywords.some((k) => lower.includes(k));
}

export function buildDigest(items, state) {
  const safe = items.filter((it) => !isPolitical(it.text));
  const fresh = pickUnpublished(safe, state);
  if (fresh.length === 0) return null;
  const top = fresh.slice(0, 3);
  // Do not claim "top by rating" when ratings are unavailable (main page down).
  const rated = top.some((it) => it.score > 0);
  const title = rated ? `Топ-${top.length} шутки дня` : "Свежие шутки дня";
  const body = top.map((it, i) => `${i + 1}. ${it.text}`).join("\n\n");
  const text = buildMessage(`<b>${title}</b>\n\n`, body);
  return {
    kind: "digest",
    text,
    ids: top.map((it) => String(it.id)),
    hashes: top.map((it) => textHash(it.text)),
    rated,
  };
}

export function buildRubric(items, state, date = new Date()) {
  const safe = items.filter((it) => !isPolitical(it.text));
  const fresh = pickUnpublished(safe, state);
  if (fresh.length === 0) return null;
  const theme = themeFor(date);
  const matched = fresh.filter((it) => matchesTheme(it.text, theme));
  const joke = matched[0] || fresh[0];
  const header = matched[0] ? `<b>Рубрика: ${escapeHtml(theme.label)}</b>\n\n` : "";
  return {
    kind: "rubric",
    text: buildMessage(header, joke.text),
    ids: [String(joke.id)],
    hashes: [textHash(joke.text)],
    themed: Boolean(matched[0]),
    theme: theme.label,
  };
}

function cleanAiText(raw) {
  let t = raw.trim();
  t = t.replace(/^```[a-z]*\n?/i, "").replace(/```$/g, "").trim();
  t = t.replace(/^(шутка|анекдот|вот шутка|ответ)\s*[:\-—]\s*/i, "");
  t = t.replace(/^["«“]+|["»”]+$/g, "").trim();
  t = t.replace(/\s*\n\s*/g, " ").trim();
  return t;
}

export async function buildAi(log = () => {}, state = null) {
  const prompt =
    "Придумай одну короткую смешную шутку про школу и жизнь подростка. " +
    "Только текст шутки, без пояснений, без кавычек, без списков, до 300 символов.";
  let raw;
  try {
    raw = await fetchText(`https://text.pollinations.ai/${encodeURIComponent(prompt)}`, { timeout: 60000, attempts: 1 });
  } catch (err) {
    log(`[warn] pollinations unavailable: ${err.message}`);
    return null;
  }
  const joke = cleanAiText(raw);
  if (!isUsableJoke(joke, { max: 500 })) {
    log(`[warn] pollinations returned unusable text: ${JSON.stringify(raw.slice(0, 120))}`);
    return null;
  }
  if (isPolitical(joke)) {
    log("[warn] pollinations returned a political joke; skipping it");
    return null;
  }
  const hash = textHash(joke);
  if (state?.sent_hashes?.includes(hash)) {
    log("[warn] pollinations repeated an already sent joke; will retry next run");
    return null;
  }
  return {
    kind: "ai",
    text: buildMessage("<b>Шутка от бота</b>\n\n", joke, "\n\n<i>написано ботом</i>"),
    ids: [],
    hashes: [hash],
    aiText: joke,
  };
}

export function emptyState() {
  return {
    cycle: 0,
    attempts: 0,
    pending: null,
    pending_kind: null,
    pending_attempts: 0,
    published_ids: [],
    sent_hashes: [],
    updated_at: null,
  };
}

export function loadState(path = STATE_PATH) {
  if (!existsSync(path)) return emptyState();
  try {
    const raw = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw);
    return {
      cycle: Number.isInteger(parsed.cycle) ? parsed.cycle : 0,
      attempts: Number.isInteger(parsed.attempts) ? parsed.attempts : 0,
      pending: parsed.pending && typeof parsed.pending === "object" ? parsed.pending : null,
      pending_kind: typeof parsed.pending_kind === "string" ? parsed.pending_kind : null,
      pending_attempts: Number.isInteger(parsed.pending_attempts) ? parsed.pending_attempts : 0,
      published_ids: Array.isArray(parsed.published_ids) ? parsed.published_ids.map(String) : [],
      sent_hashes: Array.isArray(parsed.sent_hashes) ? parsed.sent_hashes.map(String) : [],
      updated_at: parsed.updated_at || null,
    };
  } catch (err) {
    throw new Error(`state.json is corrupt: ${err.message}`);
  }
}

export function saveState(state, path = STATE_PATH) {
  state.published_ids = [...new Set(state.published_ids.map(String))].slice(-500);
  state.sent_hashes = [...new Set(state.sent_hashes)].slice(-500);
  state.updated_at = new Date().toISOString();
  writeFileSync(path, JSON.stringify(state, null, 2) + "\n", "utf8");
}

export function advanceCycle(state) {
  state.cycle = (state.cycle + 1) % 3;
  state.attempts = 0;
}

export function applyPost(state, post) {
  state.published_ids.push(...post.ids);
  state.sent_hashes.push(...post.hashes);
  state.pending = null;
  state.pending_kind = null;
  state.pending_attempts = 0;
  advanceCycle(state);
}

// Returns the Telegram error with .status so callers can tell config errors
// (401/403/404 bad token, 400 bad chat) from network failures.
export async function sendTelegram(token, chatId, post) {
  let res;
  try {
    res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: post.text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(20000),
    });
  } catch (err) {
    err.status = 0;
    throw err;
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    const err = new Error(`Telegram sendMessage failed: HTTP ${res.status} ${data?.description || ""}`.trim());
    err.status = res.status;
    throw err;
  }
  return data.result;
}

// Validate token format and that the bot is alive. Throws on config errors.
export async function verifyBot(token) {
  if (!/^\d{6,}:[A-Za-z0-9_-]{30,}$/.test(token)) {
    const err = new Error("TELEGRAM_TOKEN does not look like a bot token");
    err.status = 401;
    throw err;
  }
  const res = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    const err = new Error(`Telegram getMe failed: HTTP ${res.status} ${data?.description || ""}`.trim());
    err.status = res.status;
    throw err;
  }
  return data.result;
}

export function describePost(post) {
  return { kind: post.kind, text: post.text, ids: post.ids };
}

export { ROOT, STATE_PATH, TG_LIMIT, MAX_ATTEMPTS };
