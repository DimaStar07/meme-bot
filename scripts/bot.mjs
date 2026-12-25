// Core logic for the Telegram joke bot. No dependencies, Node.js 22+.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { replaceNames } from "./names.mjs";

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

// Canonical form for duplicate detection: case, "ё", punctuation, line breaks
// and attribution tails ("© Имя") do not make a different joke. Two prints of
// the same anecdote with different formatting compare equal after this.
export function canonText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/©[^\n]*/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// Character trigram (shingle) set for fuzzy near-duplicate matching.
export function charShingles(text) {
  const s = canonText(text);
  const set = new Set();
  const t = " " + s + " ";
  for (let i = 0; i < t.length - 2; i++) set.add(t.slice(i, i + 3));
  return set;
}

export function shingleSimilarity(a, b) {
  if (!a.size || !b.size) return 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let inter = 0;
  for (const x of small) if (large.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

// Share of the shorter text's shingles found in the longer one. Jaccard
// (shingleSimilarity) drops when a reprint is much longer or shorter than the
// original ("— Колян, наш Мишка похоже гей!..." vs the one-line version),
// containment stays high. It is only trusted when Jaccard is also above a
// floor, otherwise every short joke inside a long one would count as a repeat.
export function shingleContainment(a, b) {
  if (!a.size || !b.size) return 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let inter = 0;
  for (const x of small) if (large.has(x)) inter++;
  return inter / small.size;
}

// The same joke comes back in different prints: punctuation, "зодчие" vs
// "архитекторы", "Рабинович" vs "мужик", an attribution line, a longer
// retelling of the same punchline. Repeats can land at Jaccard 0.27-0.52 while
// different jokes that share a setup stay under 0.30. So: Jaccard >= 0.42, or
// a strong containment (>= 0.55) with Jaccard >= 0.25, or a near-total
// containment (>= 0.70) of a shorter joke with Jaccard >= 0.20.
export const FUZZY_THRESHOLD = 0.42;
export const FUZZY_CONTAIN = 0.55;
export const FUZZY_CONTAIN_MIN = 0.25;
export const FUZZY_CONTAIN_HIGH = 0.70;
export const FUZZY_CONTAIN_HIGH_MIN = 0.20;

export function isNearRepeatShingles(a, b) {
  const j = shingleSimilarity(a, b);
  if (j >= FUZZY_THRESHOLD) return true;
  if (j < FUZZY_CONTAIN_HIGH_MIN) return false;
  const c = shingleContainment(a, b);
  if (j >= FUZZY_CONTAIN_MIN && c >= FUZZY_CONTAIN) return true;
  if (j >= FUZZY_CONTAIN_HIGH_MIN && c >= FUZZY_CONTAIN_HIGH) return true;
  return false;
}

// A joke is political/risky if it mentions politics, war or state power.
// Deliberately narrow: everyday topics (boss, wife, mother-in-law, school,
// money, taxes, pensions) are NOT filtered. "сво" and "трамп" need word
// boundaries because they occur inside ordinary words ("свой", "трамплин").
const POLITICAL_PATTERNS = [
  /(?<![а-яёa-z])сво(?![а-яёa-z])/i,
  /(?<![а-яёa-z])путин/i,
  // "— Владимир Владимирович, бензин дорожает..." (vsa-8309, posted as #282):
  // a joke addressed to the president is political even without "Путин".
  /владимир\s+владимирович/i,
  /(?<![а-яёa-z])ввп(?![а-яёa-z])/i,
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
  // ---- widened on 22.12.2026 after #309, #312, #313, #315, #321 slipped through:
  // state power, church, security forces, news, wars and USSR-era politics.
  /лужков/i,
  /брежнев/i,
  /генсек/i,
  /(?<![а-яёa-z])ссср(?![а-яёa-z])/i,
  /советск/i,
  /конституц/i,
  /един(?:ая|ой|ую|ых)\s+росси/i,
  /единоросс/i,
  /партбилет/i,
  /профсоюз/i,
  /стерлигов/i,
  /православн/i,
  /патриарх/i,
  /ватикан/i,
  /церкв/i,
  /храм/i,
  /рождеств/i,
  /пасх/i,
  /религи/i,
  /свящ/i,
  /мусульман/i,
  /кпсс/i,
  /пионер/i,
  /милиц/i,
  /полиц/i,
  /омон/i,
  /(?<![а-яёa-z])гаи(?![а-яёa-z])/i,
  /гибдд/i,
  /(?<![а-яёa-z])фсб(?![а-яёa-z])/i,
  /(?<![а-яёa-z])кгб(?![а-яёa-z])/i,
  /(?<![а-яёa-z])вдв(?![а-яёa-z])/i,
  /десант/i,
  /арми[яиюей]/i,
  /(?<![а-яёa-z])мэр(?![а-яёa-z])/i,
  /губернатор/i,
  /чиновник/i,
  /росси(?:я|и|ю|ей|йск)/i,
  /милонов/i,
  /экстремист/i,
  /иноагент/i,
  /пропаганд/i,
  // ---- widened again on 22.12.2026 after #213, #198, #216, #222, #264, #292,
  // #340 (USSR-era leaders, ideologies, US/EU politics, military commissars):
  /ельцин/i,
  /борис\s+николаевич/i,
  /сталин/i,
  /(?<![а-яёa-z])либерал/i,
  /клинтон|хиллари/i,
  /(?<![а-яёa-z])сша(?![а-яёa-z])/i,
  /революц/i,
  /джихад/i,
  /евросоюз|европейск[а-яё]*\s+союз/i,
  /(?<![а-яёa-z])дум(?:а|ы|е|у|ой)(?![а-яёa-z])/i,
  /военком/i,
  // ---- Civil War / Chapaev cycle slipped in as #342.2 (22.12.2026).
  /чапаев|петьк|фурманов/i,
  /(?<![а-яёa-z])анк[аеу](?![а-яёa-z])/i,
  /васил(?:ий|ь)\s+иваныч/i,
];

export function isPolitical(text) {
  if (!text) return false;
  return POLITICAL_PATTERNS.some((re) => re.test(text));
}

// ---- Channel theme: gay jokes only ---------------------------------------
// The channel changed direction on 15.12.2026: it posts only jokes about gay
// men. Two separate things are checked:
//   1. isGayJoke  — the joke is ABOUT gay people (a slur used as a generic
//      insult, e.g. "пидарасы" about traffic police, does not count);
//   2. isPolitical — legitimate themes (parade bans, Milonov, Duma) are
//      dropped anyway, because the channel is jokes, not news.
// "гей" needs word boundaries: "гейзер" and "галерея" are not gay jokes.
const GAY_MARKERS = [
  /(?<![а-яё-])гей(?![а-яё])/i,
  // "эге-ге-гей" is a shout, not a noun: require no hyphen before.
  /(?<![а-яё-])ге[йя]м(?![а-яё])|(?<![а-яё-])ге[йя]ми(?![а-яё])|(?<![а-яё-])ге[йя]х(?![а-яё])/i,
  /гейск/i,
  /гей-парад|гей-клуб|гей-бар|гей-свадьб|гей-движен/i,
  /педик|пидо?р|пидар|пидор/i,
  /гомосек|гомосятин|гомик/i,
  /(?<![а-яё])голуб(?:ые|ых|ым|ыми|ого|ому)(?![а-яё])/i,
  /однопол/i,
  // Lesbians and bisexuals belong to the same subject: the channel is about
  // same-sex humour, not only about men.
  /лесби/i,
  /бисексуал/i,
  /трансгендер|транс-?женщин|транс-?мужчин/i,
  /прайд(?:-|а|е|у|ом)?(?![а-яё])/i,
  /мужелож/i,
  /заднеприводн/i,
  /нетрадиционн(?:ой|ая|ые) ориентац/i,
];

// The theme check exists only to keep out accidental letter sequences
// (Альцгеймер, "эге-ге-гей"), so it is the same marker list. Owner's call on
// 15.12.2026: the slur used as a plain insult ("Пидорасы!" at football, at
// traffic police) counts as a gay joke for this channel too.
const GAY_THEME = GAY_MARKERS;

export function isGayJoke(text) {
  if (!text) return false;
  if (!GAY_MARKERS.some((re) => re.test(text))) return false;
  return GAY_THEME.some((re) => re.test(text));
}

// ---- Additional channel topics (25.12.2026) ------------------------------
// The owner added eight topics next to the gay jokes. Labels are kept in the
// owner's spelling ("серцеед", "рваные тузы") on purpose. "пошлый юмор" is a
// genre, so it matches by dirty vocabulary instead of the literal phrase.
// Sexual vocabulary only. General obscenity (хуй, пизда, ебать, блядь) is not
// a marker of the genre by itself: "Вопрос в редакцию... нахуй" is a wordplay
// joke, not dirty humour. The topic is about sex and bodies in the punchline.
const DIRTY_RE =
  /(?<![а-яё])(?:секс(?:а|у|ом|е|альн[а-яё]*)?|минет(?:а|ом|е|ы|ов)?|оргазм[а-яё]*|трахал[а-яё]*|трахать|трахает|трахают|трахаю|трахался|трахаются|трахнул[а-яё]*|трахн[а-яё]*|онанизм|онанист[а-яё]*|мастурби[а-яё]*|мастурбир[а-яё]*|порн[а-яё]+|проститутк[а-яё]*|проститут[а-яё]*|презерватив[а-яё]*|сперм[а-яё]*|эрекц[а-яё]*|эректильн[а-яё]*|вагин[а-яё]*|клитор[а-яё]*|любовниц[а-яё]*|любовник[а-яё]*|голеньк[а-яё]*|голый|голая|голое|голую|голые|голых|голым|голого|голой|раздет[а-яё]*|раздева[а-яё]*|письк[а-яё]*|писю|сиськ[а-яё]*|сисек|сисяст[а-яё]*|тит[ьи]к[а-яё]*|груд[ьи](?![а-яё])|груд(?:ей|ями)|кончил[а-яё]*|кончить|возбудил[а-яё]*|возбужд[а-яё]*|трусик[а-яё]*|трусики|лифчик[а-яё]*|переспал[а-яё]*|переспать|интим[а-яё]*|извращен[а-яё]*|похотл[а-яё]*|разврат[а-яё]*|нимфоманк[а-яё]*|стриптиз[а-яё]*|дрочил[а-яё]*|дрочит[а-яё]*|дрочк[а-яё]*|сперматозоид[а-яё]*|яйцеклетк[а-яё]*|полов(?:ой|ая|ые|ых|ым)\s+(?:акт|орган|жизн|связ|член)|пошл(?:ый|ая|ое|ые|ого|ой|ом|ую|ых|ым)\s+(?:анекдот|шутк|юмор)[а-яё]*)(?![а-яё])/i;

export const TOPIC_THEMES = [
  { label: "коч", tag: "#коч", re: /(?<![а-яё])коч(?![а-яё])|коч[\s-]*братан/i },
  { label: "голда", tag: "#голда", re: /(?<![а-яё])голд(?:а|ы|е|у|ой|ою)(?![а-яё])/i },
  { label: "пантера", tag: "#пантера", re: /пантер/i },
  { label: "кабилджон", tag: "#кабилджон", re: /к[аоы]б[иеы]лдж?он/i },
  { label: "серцеед", tag: "#серцеед", re: /сер[д]?ц[её]ед/i },
  { label: "пошлый юмор", tag: "#пошлыйюмор", re: DIRTY_RE },
  { label: "рваные тузы", tag: "#рваныетузы", re: /(?:рван[а-яё]*\s+туз|туз[а-яё]*\s+рван)/i },
  { label: "сочный отчим озабочен", tag: "#отчим", re: /(?<![а-яё])отчим[а-яё]*[\s\S]*озабоч|озабоч[\s\S]*(?<![а-яё])отчим/i },
];

// All new-topic entries whose pattern matches the text.
export function topicsFor(text) {
  if (!text) return [];
  const s = String(text);
  return TOPIC_THEMES.filter((t) => t.re.test(s));
}

// Accepts either a label ("коч") or a topic object.
export function matchesTopic(text, topic) {
  if (!text) return false;
  const re = typeof topic === "string" ? TOPIC_THEMES.find((t) => t.label === topic)?.re : topic?.re;
  return re ? re.test(String(text)) : false;
}

// What the channel may post: gay jokes (the core theme) plus the eight added
// topics. Still never a political joke: isPolitical() is applied separately.
export function isPostableJoke(text) {
  return isGayJoke(text) || topicsFor(text).length > 0;
}

// The channel's easter egg: a spoiler that hides the same phrase everywhere.
// Telegram renders <tg-spoiler> as a blur the reader taps to reveal. Every
// third sent post carries it; the counter lives in state so restarts do not
// reset the rhythm.
export const SPOILER_TEXT = "Любопытный пидор";
export const SPOILER_HTML = `<tg-spoiler>${SPOILER_TEXT}</tg-spoiler>`;

export function spoilerDue(state) {
  // The counter is the number of posts already sent, so post N carries N-1.
  // "Every third" literally means posts 3, 6, 9..., hence the off-by-one.
  return (Number(state.spoiler_counter) || 0) % 3 === 2;
}

// Truncate a RAW (not yet HTML-escaped) string.
export function truncate(text, limit = TG_LIMIT) {
  if (text.length <= limit) return text;
  return text.slice(0, limit - 1).replace(/\s+\S*$/, "") + "…";
}

export function hashtagsFor(text, kind = "joke") {
  const raw = String(text || "");
  const t = raw.replace(/<[^>]*>/g, " ").toLowerCase();
  const tags = [];
  const gay = isGayJoke(raw);
  if (gay) {
    // Broad tags for the core theme: these are the queries people type.
    tags.push("#гейанекдоты");
    tags.push("#гейюмор");
    if (kind === "meme" || kind === "digest") tags.push("#геймемы");
  }
  // Added topics get their own searchable tag.
  for (const topic of topicsFor(raw)) {
    if (!tags.includes(topic.tag)) tags.push(topic.tag);
    if (!gay) break; // one topic tag per post is enough
  }
  if (gay) {
    // One topic tag chosen from the joke itself, so search finds the concrete
    // thing ("гей-парад", "каминг-аут"), not just the generic feed name.
    const topic =
      /гей[- ]парад|парад/.test(t) ? "#гейпарад"
      : /каминг[- ]?аут|признал|призналс/.test(t) ? "#камингаут"
      : /гей[- ]клуб|клуб/.test(t) ? "#гейклуб"
      : /свидан|встреча/.test(t) ? "#свидание"
      : /свадьб|жен[аи]/.test(t) ? "#гейсвадьба"
      : /работ|начальник|шеф|коллег/.test(t) ? "#работа"
      : /родител|мама|мать|папа|отец|бабушк/.test(t) ? "#родители"
      : /интернет|приложен|тикток|tinder/i.test(t) ? "#знакомства"
      : /арми|военн/.test(t) ? "#армия"
      : /врач|доктор|больниц|аптек/.test(t) ? "#врач"
      : /спортзал|фитнес|качалк|тренажер/.test(t) ? "#спортзал"
      : null;
    if (topic && !tags.includes(topic)) tags.push(topic);
  }
  // At most three: a wall of tags looks like spam and Telegram search does not
  // reward it.
  return tags.slice(0, 3).join(" ");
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

// ---- Offline pool -------------------------------------------------------
// Live anekdot.ru gives ~10 new jokes a day and they are mostly weak. The
// curated archive (data/pool.json, ~1000 jokes sorted by rating) is funnier
// and endless: a post every 30 minutes needs 48 jokes a day.
const POOL_PATH = join(ROOT, "data", "pool.json");
// Genre verdicts from scripts/classify-pool.mjs. "ok" = real joke; "actuality"
// = punchline needs a real event of the last ~5 years; "complaint" = grievance
// about current politics/laws/corruption with no punchline. Only "ok" is posted.
const POOL_FILTER_PATH = join(ROOT, "data", "pool-filter.json");
// Tone verdicts from scripts/classify-tone.mjs: the channel laughs WITH gays,
// not at them. "anti" (punchline is "gays are disgusting", calls for violence,
// plain slur with no twist) is never posted.
const TONE_PATH = join(ROOT, "data", "tone.json");
// Quality ranking from scripts/rank-jokes.mjs: id -> score. Without it the feed
// orders by the archive's raw rating, which mixes in one-liners and non-gay
// leftovers that happen to mention the topic.
const BEST_PATH = join(ROOT, "data", "best-jokes.json");

let poolCache = null;
let rawPoolTextCache = null;
let rawMemeTextCache = null;

// Raw id -> text maps used only for duplicate history: a joke published
// before a filter change must still block its own reprints.
function rawPoolTexts() {
  if (!rawPoolTextCache) {
    rawPoolTextCache = new Map();
    try {
      const arr = JSON.parse(readFileSync(POOL_PATH, "utf8").replace(/^\uFEFF/, ""));
      if (Array.isArray(arr)) for (const j of arr) if (j && j.id && j.text) rawPoolTextCache.set(String(j.id), String(j.text));
    } catch {}
  }
  return rawPoolTextCache;
}

function rawMemeTexts() {
  if (!rawMemeTextCache) {
    rawMemeTextCache = new Map();
    try {
      const arr = JSON.parse(readFileSync(MEMES_PATH, "utf8").replace(/^\uFEFF/, ""));
      if (Array.isArray(arr)) for (const m of arr) if (m && m.id && m.text) rawMemeTextCache.set(String(m.id), String(m.text));
    } catch {}
  }
  return rawMemeTextCache;
}

// All texts already published in the channel, as canonical keys + shingles.
// Sources: state.sent_texts (new posts) and the published id lists resolved
// against the archive pools (history from before sent_texts existed).
export function buildHistory(state) {
  const keys = new Set();
  const shingles = [];
  const add = (text) => {
    const c = canonText(text);
    if (c.length < 15 || keys.has(c)) return;
    keys.add(c);
    shingles.push(charShingles(c));
  };
  for (const t of state.sent_texts || []) add(t);
  const rp = rawPoolTexts();
  const rm = rawMemeTexts();
  for (const id of state.published_ids || []) {
    const s = String(id);
    add(rp.get(s) || rm.get(s) || "");
  }
  for (const id of state.published_meme_ids || []) {
    const s = String(id);
    let t = rm.get(s) || "";
    if (!t && s.startsWith("card-")) t = rp.get(s.slice(5)) || "";
    add(t);
  }
  return { keys, shingles };
}

export function isRepeatText(text, history, hashes = null) {
  if (hashes && hashes.has(textHash(text))) return true;
  const c = canonText(text);
  if (!c) return false;
  if (history.keys.has(c)) return true;
  if (c.length < 15) return false;
  const sh = charShingles(c);
  for (const h of history.shingles) {
    if (isNearRepeatShingles(sh, h)) return true;
  }
  return false;
}

export function loadPool() {
  if (poolCache) return poolCache;
  if (!existsSync(POOL_PATH)) throw new Error(`joke pool not found: ${POOL_PATH}`);
  const raw = readFileSync(POOL_PATH, "utf8").replace(/^\uFEFF/, "");
  const items = JSON.parse(raw);
  if (!Array.isArray(items) || items.length === 0) throw new Error("joke pool is empty");
  const verdicts = existsSync(POOL_FILTER_PATH)
    ? JSON.parse(readFileSync(POOL_FILTER_PATH, "utf8").replace(/^\uFEFF/, ""))
    : {};
  const rank = existsSync(BEST_PATH)
    ? new Map(JSON.parse(readFileSync(BEST_PATH, "utf8").replace(/^\uFEFF/, "")).map((j) => [String(j.id), j.score]))
    : new Map();
  const tones = existsSync(TONE_PATH)
    ? JSON.parse(readFileSync(TONE_PATH, "utf8").replace(/^\uFEFF/, ""))
    : {};
  poolCache = items
    .map((j) => ({
      id: String(j.id),
      text: j.text,
      score: Number(j.plus) || 0,
      // A ranked joke outranks an unranked one: the ranked set was scored on
      // dialogue shape and punchline placement, which is what the channel is.
      rank: rank.get(String(j.id)) ?? null,
      tone: (tones[String(j.id)] || {}).tone || "unknown",
      source: "pool",
      link: j.url || `https://www.anekdot.ru/id/${j.id}/`,
      verdict: (verdicts[String(j.id)] || {}).verdict || "unknown",
    }))
    // Only an explicit "ok" is postable. New pool entries are "unknown" until
    // scripts/classify-pool.mjs has read them: defaulting to "ok" would push
    // hundreds of unread jokes straight into the channel.
    .filter((j) => j.verdict === "ok")
    // Tone: never a joke that condemns gays. Unclassified ("unknown") is
    // allowed so a missing tone pass cannot empty the channel; only "anti" is
    // hard-dropped.
    .filter((j) => j.tone !== "anti");
  return poolCache;
}

export function pickPoolJokes(state, { theme = null, limit = 1, maxLen = 900 } = {}) {
  const published = new Set(state.published_ids.map(String));
  const hashes = new Set(state.sent_hashes || []);
  // Every text ever sent, with fuzzy matching: the same anecdote reprinted
  // with other punctuation, names or line breaks must not go out again.
  const history = buildHistory(state);
  const pool = loadPool()
    .filter((j) => !published.has(j.id) && !hashes.has(textHash(j.text)))
    .filter((j) => j.text.length <= maxLen)
    // Only real archive anecdotes: generated ones read as neural slop and were
    // retired on 16.12.2026.
    .filter((j) => !/^gen-/.test(String(j.id)))
    // The channel posts gay jokes plus the topics added on 25.12.2026
    // (коч, голда, пантера, кабилджон, серцеед, пошлый юмор, рваные тузы,
    // сочный отчим озабочен). Everything else stays in the archive unselected.
    .filter((j) => isPostableJoke(j.text))
    // Topic policy: no jokes about politics, power or war. The pool path used
    // to miss this check, which is how vsa-8309 ("Владимир Владимирович,
    // бензин дорожает") reached the channel as #282.
    .filter((j) => !isPolitical(j.text));

  const matched = theme ? pool.filter((j) => matchesTheme(j.text, theme)) : [];
  // A ranked joke beats an unranked one, then the quality score decides, then
  // the archive rating. Ranking is rebuilt by scripts/rank-jokes.mjs; if it is
  // missing, every rank is null and the order falls back to the rating.
  const byRank = (a, b) => (b.rank ?? -1) - (a.rank ?? -1) || b.score - a.score;
  const sortedPool = [...pool].sort(byRank);
  let groups;
  if (matched.length >= limit) {
    groups = [[...matched].sort(byRank)];
  } else {
    // The added topics must actually reach the feed. rank-jokes.mjs only
    // scored the original gay pool, so an unranked "пошлый юмор" joke would
    // sit behind all ~400 ranked gay jokes for weeks. Mix the two streams:
    // core gay jokes and added-topic jokes, alternating who leads. One of
    // three digest entries is from the added topics; single jokes alternate.
    const core = [...pool].filter((j) => isGayJoke(j.text)).sort(byRank);
    const other = [...pool].filter((j) => !isGayJoke(j.text)).sort(byRank);
    if (!core.length || !other.length) {
      groups = [sortedPool];
    } else {
      // spoiler_counter counts sent posts and moves together with cycle:
      // six consecutive posts cover two full digest/joke/meme rounds, so the
      // parity flips from one round to the next.
      const phase = (((Number(state.spoiler_counter) || 0) % 6) + 6) % 6;
      const preferOther = phase >= 3;
      groups =
        limit >= 3
          ? preferOther
            ? [other, core, core]
            : [core, other, core]
          : preferOther
            ? [other, core]
            : [core, other];
      // Any remaining slots are filled from the rest of the pool by rank.
      groups.push(sortedPool);
    }
  }
  const out = [];
  const used = new Set();
  const tryGroup = (arr) => {
    for (const j of arr) {
      if (used.has(j.id)) continue;
      if (isRepeatText(j.text, history, hashes)) continue;
      // Owner's rule: person names in jokes are replaced with the channel cast.
      const display = replaceNames(j.text);
      if (display !== j.text) {
        if (hashes.has(textHash(display)) || isRepeatText(display, history, hashes)) continue;
      }
      used.add(j.id);
      out.push(display === j.text ? j : { ...j, text: display, rawText: j.text });
      // Block near-duplicates of this pick within the same digest too.
      const c = canonText(display);
      if (c.length >= 15 && !history.keys.has(c)) {
        history.keys.add(c);
        history.shingles.push(charShingles(c));
      }
      return true;
    }
    return false;
  };
  for (const g of groups) {
    if (out.length >= limit) break;
    if (tryGroup(g)) continue;
    // The preferred group is exhausted or all its candidates repeat: fill
    // this slot from any other group before giving up.
    for (const g2 of groups) {
      if (g2 !== g && tryGroup(g2)) break;
    }
  }
  return out;
}

export function buildPoolDigest(state) {
  // Three jokes must fit one Telegram message (4096 chars incl. HTML). Never
  // let buildMessage cut a joke in half: add items only while they fit.
  const candidates = pickPoolJokes(state, { limit: 3, maxLen: 380 });
  if (candidates.length === 0) return null;

  const picked = [];
  let body = "";
  for (const it of candidates) {
    const next = picked.length === 0 ? it.text : `${body}\n\n${picked.length + 1}. ${it.text}`;
    const candidateBody = picked.length === 0 ? `1. ${it.text}` : next;
    if (candidateBody.length + 40 > TG_LIMIT) break;
    picked.push(it);
    body = candidateBody;
  }
  if (picked.length === 0) return null;

  return {
    kind: "digest",
    text: `<b>Топ-${picked.length} шутки</b>\n\n${escapeHtml(body)}`,
    ids: picked.map((it) => it.id),
    hashes: picked.map((it) => textHash(it.text)),
    texts: picked.map((it) => it.text),
    rated: true,
  };
}

export function buildPoolJoke(state, date = new Date()) {
  // Best-rated unpublished joke, no thematic label: theme matching on a
  // 1000-joke pool pulled in random text ("деньги" on a joke about Germany).
  const [joke] = pickPoolJokes(state, { limit: 1, maxLen: 900 });
  if (!joke) return null;
  return {
    kind: "joke",
    text: buildMessage("", joke.text),
    ids: [joke.id],
    hashes: [textHash(joke.text)],
    texts: [joke.text],
    topics: topicsFor(joke.text).map((t) => t.label),
  };
}

export function pickUnpublished(items, state) {
  const published = new Set(state.published_ids.map(String));
  const hashes = new Set(state.sent_hashes || []);
  const history = buildHistory(state);
  return items.filter(
    (it) => !published.has(String(it.id)) && !hashes.has(textHash(it.text)) && !isRepeatText(it.text, history, hashes)
  );
}

// ---- Memes --------------------------------------------------------------
// Pictures come from data/memes/pool.json: anekdot.ru memes that are flagged
// both "без политики" and "без эротики", OCR'd and then classified. Only an
// explicit "ok" is postable, exactly like the joke pool.
const MEMES_PATH = join(ROOT, "data", "memes", "pool.json");

let memesCache = null;

// A picture caption must be a sentence or a dialogue, not a pile of fragments.
// OCR of a collage yields many very short "lines" ("@—", "П", "©", "му"), which
// is the signature of a screenshot grid rather than a meme with a caption.
function isReadableCaption(m) {
  const src = String(m.source || "");
  // Hand-made cards always pass: their text is the joke itself.
  if (src.startsWith("card:")) return true;
  const text = String(m.text || "").trim();
  if (!text) return false;
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return false;
  const short = lines.filter((l) => l.length < 4).length;
  // More than a third of the lines being 1-3 characters means OCR noise.
  if (lines.length >= 4 && short / lines.length > 0.34) return false;
  // At least one line must look like real words.
  const words = text.split(/\s+/).filter((w) => w.replace(/[^\p{L}]/gu, "").length >= 3);
  if (words.length < 3) return false;
  // Cyrillic share: a gay joke for a Russian channel is written in Russian.
  const letters = text.replace(/[^\p{L}]/gu, "");
  if (letters.length >= 20) {
    const cyr = (letters.match(/[а-яё]/gi) || []).length;
    if (cyr / letters.length < 0.5) return false;
  }
  return true;
}

export function loadMemes() {
  if (memesCache) return memesCache;
  if (!existsSync(MEMES_PATH)) return [];
  const items = JSON.parse(readFileSync(MEMES_PATH, "utf8").replace(/^\uFEFF/, ""));
  if (!Array.isArray(items)) return [];
  memesCache = items
    .filter((m) => m.verdict === "ok" && m.img)
    // A crawled picture is only usable if its caption reads as a sentence.
    // Bing image search returns collages, cropped fragments and screenshots of
    // someone else's chat: OCR finds "text" in them, the classifier calls them
    // a joke, and the feed gets an unreadable blob. The cheap check catches it:
    // too many short fragments per line means a collage, not a caption.
    .filter((m) => isReadableCaption(m))
    .map((m) => ({
      id: String(m.id),
      img: m.img,
      votes: Number(m.votes) || 0,
      w: Number(m.w) || 0,
      h: Number(m.h) || 0,
      text: m.text || "",
      source: m.source || "",
    }))
    // VK pictures have no vote count to compare with anekdot.ru's ratings, so
    // ordering by votes alone would park every one of them behind 700 old
    // anekdot memes. Instead alternate: one VK picture, then one anekdot one.
    // The channel needs the VK material to actually reach the feed.
    .sort((a, b) => {
      const av = a.source.startsWith("vk:") ? 1 : 0;
      const bv = b.source.startsWith("vk:") ? 1 : 0;
      if (av !== bv) return av - bv;
      return b.votes - a.votes;
    });
  return memesCache;
}

export function buildMeme(state) {
  const published = new Set((state.published_meme_ids || []).map(String));
  // Like the joke pool, pictures are now gay-themed only: the channel's topic
  // changed on 15.12.2026. An unthemed picture is worse than no picture, so the
  // caller falls back to a joke when this returns null.
  // A card is a rendering of a joke text, so posting it after the same joke
  // already went out as text repeats the punchline. Skip cards whose text was
  // already sent; the card queue is large enough that this costs nothing.
  const sentHashes = new Set((state.sent_hashes || []).map(String));
  // Pictures and joke cards carry text too: a card of a joke already posted,
  // or a photo whose caption repeats an earlier joke, is a repeat.
  const history = buildHistory(state);
  const fresh = loadMemes().filter(
    (m) =>
      !published.has(m.id) &&
      isPostableJoke(m.text) &&
      !isPolitical(m.text) &&
      !/^gen-|card-gen-/.test(String(m.id) + String(m.source || "")) &&
      !isRepeatText(m.text, history, sentHashes)
  );
  if (!fresh.length) return null;
  // Alternate between VK, local files (bing/joy), and anekdot.ru so no single
  // source takes over the feed. Local pictures have votes=0 and would sit at
  // the very end if sorted by votes, so they are picked by source balance,
  // not by rating. The balance is read from what is already published, so it
  // needs no new state field and stays correct across restarts.
  const vk = fresh.filter((m) => m.source.startsWith("vk:"));
  const local = fresh.filter((m) => m.source.startsWith("bing:") || m.source.startsWith("joy:"));
  // Joke cards are rendered from the channel's own best jokes: they are the
  // most reliable material, so they get their own queue instead of being
  // lumped into "other" where 150 of them would drown everything else.
  const cards = fresh.filter((m) => m.source.startsWith("card:"));
  const other = fresh.filter(
    (m) => !m.source.startsWith("vk:") && !m.source.startsWith("bing:") && !m.source.startsWith("joy:") && !m.source.startsWith("card:")
  );
  const publishedIds = state.published_meme_ids || [];
  const doneOf = (prefixes) => publishedIds.filter((id) => prefixes.some((p) => String(id).startsWith(p))).length;
  const doneLocal = doneOf(["bing-", "joy-"]);
  const doneVk = doneOf(["vk-"]);
  const doneCards = doneOf(["card-"]);
  const doneOther = publishedIds.length - doneLocal - doneVk - doneCards;
  // The source with the fewest posts so far goes next; ties keep the order
  // local -> card -> vk -> other so the new material reaches the feed early.
  const order = [
    { done: doneLocal, list: local },
    { done: doneCards, list: cards },
    { done: doneVk, list: vk },
    { done: doneOther, list: other },
  ].filter((s) => s.list.length > 0);
  order.sort((a, b) => a.done - b.done);
  const meme = order[0].list[0];
  return {
    kind: "meme",
    photo: meme.img,
    // A picture needs almost no caption: the channel name in the footer is
    // enough, and the joke is in the picture itself. Only text memes keep a
    // short attribution-free caption so the post is not empty in previews.
    caption: "",
    ids: [],
    memeIds: [meme.id],
    // The visible text of the picture / card, recorded in history on publish
    // so the same joke cannot come back later as a text post or another card.
    hashes: [textHash(meme.text)],
    texts: [meme.text],
    // Caption is empty for pictures; hashtags are matched against the text
    // printed inside the picture instead.
    tagsText: meme.text,
  };
}export function moscowWeekday(date = new Date()) {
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
  // Owner's rule: person names in jokes are replaced with the channel cast.
  const shown = top.map((it) => replaceNames(it.text));
  // Do not claim "top by rating" when ratings are unavailable (main page down).
  const rated = top.some((it) => it.score > 0);
  const title = rated ? `Топ-${top.length} шутки дня` : "Свежие шутки дня";
  const body = shown.map((t, i) => `${i + 1}. ${t}`).join("\n\n");
  const text = buildMessage(`<b>${title}</b>\n\n`, body);
  return {
    kind: "digest",
    text,
    ids: top.map((it) => String(it.id)),
    hashes: shown.map((t) => textHash(t)),
    texts: shown,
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
  const display = replaceNames(joke.text);
  const header = matched[0] ? `<b>Рубрика: ${escapeHtml(theme.label)}</b>\n\n` : "";
  return {
    kind: "rubric",
    text: buildMessage(header, display),
    ids: [String(joke.id)],
    hashes: [textHash(display)],
    texts: [display],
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
  if (state && isRepeatText(joke, buildHistory(state))) {
    log("[warn] pollinations repeated a near-duplicate joke; will retry next run");
    return null;
  }
  return {
    kind: "ai",
    text: buildMessage("<b>Шутка от бота</b>\n\n", joke, "\n\n<i>написано ботом</i>"),
    ids: [],
    hashes: [hash],
    texts: [joke],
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
    published_meme_ids: [],
    sent_hashes: [],
    sent_texts: [],
    spoiler_counter: 0,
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
      published_meme_ids: Array.isArray(parsed.published_meme_ids) ? parsed.published_meme_ids.map(String) : [],
      sent_hashes: Array.isArray(parsed.sent_hashes) ? parsed.sent_hashes.map(String) : [],
      sent_texts: Array.isArray(parsed.sent_texts) ? parsed.sent_texts.map(String) : [],
      spoiler_counter: Number.isInteger(parsed.spoiler_counter) ? parsed.spoiler_counter : 0,
      updated_at: parsed.updated_at || null,
    };
  } catch (err) {
    throw new Error(`state.json is corrupt: ${err.message}`);
  }
}

export function saveState(state, path = STATE_PATH) {
  // Never truncate history: "never repeats in the channel" has to hold after
  // the 500th post too. Dedupe only. sent_texts keeps the raw joke text (not
  // the formatted post) so the canonical form survives markup and hashtags.
  state.published_ids = [...new Set(state.published_ids.map(String))];
  state.published_meme_ids = [...new Set((state.published_meme_ids || []).map(String))];
  state.sent_hashes = [...new Set(state.sent_hashes)];
  state.sent_texts = [...new Set((state.sent_texts || []).map(String))];
  state.updated_at = new Date().toISOString();
  writeFileSync(path, JSON.stringify(state, null, 2) + "\n", "utf8");
}

export function advanceCycle(state) {
  state.cycle = (state.cycle + 1) % 3;
  state.attempts = 0;
}

export function applyPost(state, post) {
  state.published_ids.push(...(post.ids || []));
  if (post.memeIds) state.published_meme_ids = [...(state.published_meme_ids || []), ...post.memeIds];
  state.sent_hashes.push(...(post.hashes || []));
  // Remember the raw texts of everything published (jokes, digest entries,
  // picture captions and cards) for fuzzy duplicate checks.
  const texts = post.texts || [];
  if (!texts.length && post.kind === "joke" && post.text) texts.push(post.text);
  if (texts.length) state.sent_texts = [...(state.sent_texts || []), ...texts];
  // Advances the spoiler rhythm: every third post hides the catchphrase.
  state.spoiler_counter = (Number(state.spoiler_counter) || 0) + 1;
  state.pending = null;
  state.pending_kind = null;
  state.pending_attempts = 0;
  advanceCycle(state);
}

// Returns the Telegram error with .status so callers can tell config errors
// (401/403/404 bad token, 400 bad chat) from network failures.
// Telegram's own fetcher cannot pull anekdot.ru pictures (it gets a 400
// "failed to get HTTP URL content"), so a photo is downloaded here and posted
// as multipart. Node's global FormData/Blob handle that without dependencies.
// The referer has to match the host: anekdot.ru's CDN wants its own site, VK's
// CDN answers 404 when it sees a foreign referer.
async function photoForm(post) {
  let bytes;
  let type = "image/jpeg";
  // Pictures collected by collect-bing.mjs are committed to the repo, not
  // hotlinked: those hosts block the runner and change their signatures.
  if (!/^https?:/i.test(post.photo)) {
    const { readFile } = await import("node:fs/promises");
    const { dirname, join } = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    bytes = await readFile(join(root, post.photo));
    type = /\.png$/i.test(post.photo) ? "image/png" : /\.webp$/i.test(post.photo) ? "image/webp" : /\.gif$/i.test(post.photo) ? "image/gif" : "image/jpeg";
  } else {
    const referer = /vkuserphoto|userapi|vk\.com/.test(post.photo) ? "https://vk.com/" : "https://www.anekdot.ru/";
    const res = await fetch(post.photo, {
      headers: { "user-agent": "Mozilla/5.0", referer },
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw Object.assign(new Error(`meme download failed: HTTP ${res.status}`), { status: 0 });
    bytes = await res.arrayBuffer();
    type = res.headers.get("content-type") || "image/jpeg";
  }
  const ext = (post.photo.match(/\.(jpe?g|png|gif|webp)$/i) || [])[1] || "jpg";
  const form = new FormData();
  if (post.caption) {
    form.set("caption", post.caption);
    // Captions are plain text unless they carry the spoiler markup.
    if (post.caption_html) form.set("parse_mode", "HTML");
  }
  form.set("photo", new Blob([bytes], { type }), `meme.${ext}`);
  return form;
}

// Share button removed at owner's request (18.12.2026): no inline button on
// posts anymore. Kept exported in case it is ever needed again.
export const CHANNEL_URL = "https://t.me/ironichny_los";
export const SHARE_KEYBOARD = {
  inline_keyboard: [[{ text: "Переслать другу 🦌", url: `https://t.me/share/url?url=${encodeURIComponent(CHANNEL_URL)}&text=${encodeURIComponent("Гей-шутки тут:")}` }]],
};

// Returns the Telegram error with .status so callers can tell config errors
// (401/403/404 bad token, 400 bad chat) from network failures.
export async function sendTelegram(token, chatId, post) {
  let res;
  try {
    if (post.photo) {
      const form = await photoForm(post);
      // No content-type header: fetch sets the multipart boundary itself.
      res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto?chat_id=${encodeURIComponent(chatId)}`, {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(60000),
      });
    } else {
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
    }
  } catch (err) {
    err.status = 0;
    throw err;
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    const method = post.photo ? "sendPhoto" : "sendMessage";
    const err = new Error(`Telegram ${method} failed: HTTP ${res.status} ${data?.description || ""}`.trim());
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
