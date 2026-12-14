// Decide which memes may be posted.
//
// Passes, cheapest first:
//   1. keyword screen on the OCR text (same POLITICAL_PATTERNS as jokes);
//   2. with ZAI_KEY: the same genre model as the joke pool (ok / complaint /
//      actuality / erotica);
//   3. without a key: a vote threshold. The pictures already come from the
//      anekdot.ru feeds flagged "без политики" and "без эротики", so the only
//      remaining risk is a grievance caption — and step 1 removes that.
//
// Memes with no text at all are kept when the site's readers upvoted them.
//
// Usage: ZAI_KEY=... node scripts/classify-memes.mjs [--batch=10] [--limit=N]
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isPolitical } from "./bot.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const POOL = join(ROOT, "data", "memes", "pool.json");

const KEY = process.env.ZAI_KEY || "";
const HAVE_MODEL = Boolean(KEY);

// Captions need a wider blocklist than jokes: a picture of a joke usually has
// no character, so "the state/budget/church is bad" reads as a complaint even
// when it is dressed as a punchline.
const MEME_BLOCK = [
  /государств/i,
  /чиновник/i,
  /бюджет/i,
  /налог/i,
  /пенси/i,
  /льгот/i,
  /тариф/i,
  /жкх/i,
  /церков/i,
  /\bрпц\b/i,
  /патриарх/i,
  /оппозиц/i,
  /санкц/i,
  /мобилизац/i,
  /депутат/i,
  // Real events: a picture with a news caption reads as a news post, not a joke.
  /теракт/i,
  /11 сентября/i,
  /\bwtc\b/i,
  /башни-близнец/i,
  /обстрел/i,
  /бойн/i,
  /голодомор/i,
  /чернобыл/i,
  /ковид|covid/i,
  /локдаун/i,
  /\bсво\b/i,
];

function isBlockedCaption(text) {
  if (!text) return false;
  if (isPolitical(text)) return true;
  return MEME_BLOCK.some((re) => re.test(text));
}

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);
const BATCH = Number(args.batch || 10);
const LIMIT = args.limit ? Number(args.limit) : Infinity;
// A run has to stop on its own: a killed process loses the last unwritten batch
// and, worse, leaves the operator unsure whether the work landed. The deadline
// is checked between batches, so a run always ends with a consistent file.
const BUDGET_MIN = Number(args.budget || 0);
const DEADLINE = BUDGET_MIN ? Date.now() + BUDGET_MIN * 60 * 1000 : Infinity;

const SYSTEM = `Ты редактор юмористического Telegram-канала «Анекдотыч». Тебе дают распознанный текст с картинок-мемов. Реши, годится ли мем для канала.

ГЛАВНЫЙ ВОПРОС: в картинке есть ШУТКА — неожиданный поворот, панчлайн, абсурд, игра слов? Если убрать картинку, шутка останется? Если нет — это не мем для канала.

ГОДИТСЯ (verdict "ok"):
- бытовые ситуации, животные, работа, семья, отношения — с комической развязкой;
- абсурд, нелепость, игра слов, чёрный юмор, мат, пошлость, национальные стереотипы;
- реальные люди и политики КАК ПЕРСОНАЖИ шутки;
- смешная ситуация, которую видно на картинке.

НЕ ГОДИТСЯ:
- "not_a_joke" — картинка трогательная, грустная или просто красивая (спасение, катастрофа, добрый поступок, «до слёз»): это вызывает умиление или жалость, а не смех;
- "not_a_joke" — ворчание «раньше было лучше», «современная эстрада/молодёжь/нравы ужасны» без панчлайна;
- "not_a_joke" — просто утверждение, факт, цитата, скриншот переписки без шутки;
- "complaint" — жалоба на политику/законы/коррупцию/церковь/бюджет/чиновников;
- "actuality" — пересказ реальной новости (СВО, обстрелы, санкции, мобилизация, выборы, теракты, конкретные события);
- "erotica" — эротика и обнажёнка.

Сомневаешься — ставь "not_a_joke". Лучше пропустить спорный мем, чем опубликовать несмешное.

Ответ — строго JSON-массив, без текста вокруг:
[{"id":"<id>","verdict":"ok|not_a_joke|complaint|actuality|erotica","reason":"<до 10 слов по-русски>"}]`;

async function classify(batch) {
  const list = batch
    .map((m) => JSON.stringify({ id: m.id, text: (m.text || "(текста нет)").slice(0, 800) }))
    .join("\n");
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch("https://api.z.ai/api/paas/v4/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
        body: JSON.stringify({
          model: "glm-4.5-flash",
          messages: [
            { role: "system", content: SYSTEM },
            { role: "user", content: list },
          ],
          temperature: 0.1,
          max_tokens: 2000,
          thinking: { type: "disabled" },
        }),
        signal: AbortSignal.timeout(120000),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(`HTTP ${res.status} ${JSON.stringify(data).slice(0, 200)}`);
      let text = data.choices?.[0]?.message?.content || "";
      text = text.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
      const start = text.indexOf("[");
      const end = text.lastIndexOf("]");
      if (start < 0 || end < 0) throw new Error("no JSON array: " + text.slice(0, 200));
      const parsed = JSON.parse(text.slice(start, end + 1));
      if (!Array.isArray(parsed)) throw new Error("not an array");
      return parsed;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  throw lastErr;
}

// Emotional bait is the hardest failure to catch: "a poor child feeds a kitten"
// got through the model as "unreadable text, probably fine". Words that promise
// pity, tenderness or a lesson are not a joke, whatever the picture shows.
// Declared before the screening loop below uses it.
const TEARJERKER = [
  /тот,?\s+у\s+кого\s+мало/i,
  /гораздо\s+больше/i,
  /до\s+слёз|до\s+слез/i,
  /мурашки/i,
  /не\s+оставайтесь\s+равнодушными/i,
  /берегите\s+(?:близких|животных|себя)/i,
  /самое\s+ценное/i,
  /спас(?:ает|ают|ение)\b/i,
  /низкий\s+поклон/i,
  /просто\s+добрый/i,
  /а\s+вы\s+бы\s+смогли/i,
];

function isTearjerker(text) {
  if (!text) return false;
  return TEARJERKER.some((re) => re.test(text));
}

const pool = JSON.parse(readFileSync(POOL, "utf8").replace(/^\uFEFF/, ""));

// Re-screen everything already marked "ok" against the wider caption blocklist:
// a verdict given before this rule existed must not survive it.
for (const m of pool) {
  if (m.verdict === "ok" && m.text && isBlockedCaption(m.text)) {
    m.verdict = "complaint";
    m.reason = "политика в тексте картинки (повторный отсев)";
  }
  if (m.verdict === "ok" && isTearjerker(m.text)) {
    m.verdict = "not_a_joke";
    m.reason = "слёзовыжималка, а не шутка (повторный отсев)";
  }
}

// Retroactive: an `ok` given to a captionless picture before this rule existed
// is exactly the husky-puppies case, so it must not survive it.
for (const m of pool) {
  if (m.verdict === "ok" && (!m.text || m.text.trim().length < 8)) {
    m.verdict = "not_a_joke";
    m.reason = `без подписи, голоса ${m.votes} — проверить нечего (повторный отсев)`;
  }
}

// Re-check: the first version of the prompt let "touchy photo" and "things were
// better back then" through as jokes. RECLASSIFY=1 reopens every `ok` that was
// given by that old prompt — and only those: the `rechecked` flag makes sure a
// second run does not reopen the memes the first run already judged again
// (that loop was silently throwing away hours of work).
const RECLASSIFY = process.env.RECLASSIFY === "1";
if (RECLASSIFY) {
  let n = 0;
  for (const m of pool) {
    if (m.verdict === "ok" && !m.rechecked) {
      m.verdict = "unknown";
      m.reason = "перепроверка новым критерием";
      n++;
    }
  }
  console.log(`[reclassify] reopened ${n} memes`);
}

let candidates = pool.filter((m) => m.verdict === "unknown" && m.ocr_done);

// Pass 1: keyword screen. Anything political in the caption never reaches the model.
for (const m of candidates) {
  if (m.text && isBlockedCaption(m.text)) {
    m.verdict = "complaint";
    m.reason = "политика в тексте картинки";
  } else if (isTearjerker(m.text)) {
    m.verdict = "not_a_joke";
    m.reason = "слёзовыжималка по ключевым словам";
  }
}
candidates = candidates.filter((m) => m.verdict === "unknown");
console.log(`[start] ${candidates.length} memes to classify`);

// Textless pictures are dropped, even from the flagged feeds. Votes only say the
// picture was popular, not that it is a joke: a photo of husky puppies from the
// "no politics, no erotica" feed got 160 votes and was posted as a meme. A
// classifier that reads captions cannot judge a picture it has no words for.
const textless = candidates.filter((m) => !m.text || m.text.length < 8);
for (const m of textless) {
  m.verdict = "not_a_joke";
  m.reason = m.trusted ? `без подписи, голоса ${m.votes} — проверить нечего` : "без текста, источник без фильтра";
}

// A short OCR result ("Годы спустя", "Мик") is a picture whose joke is visual.
// For an archive meme that is unscreenable, so it needs more text to qualify.
for (const m of candidates) {
  if (m.verdict === "unknown" && !m.trusted && m.text && m.text.length < 25) {
    m.verdict = "actuality";
    m.reason = "слишком мало текста для проверки";
  }
}

// No model key: leave everything untouched (still "unknown", still not postable).
// Guessing by votes alone let a news picture through once already; a meme pool
// that waits for a real classification is better than a channel full of misses.
if (!HAVE_MODEL) {
  writeFileSync(POOL, JSON.stringify(pool, null, 1) + "\n", "utf8");
  const stats = {};
  for (const m of pool) stats[m.verdict || "unknown"] = (stats[m.verdict || "unknown"] || 0) + 1;
  console.log(`[done, no model: textless/vote rules only] ${JSON.stringify(stats)}`);
  process.exit(0);
}

const todo = candidates.filter((m) => m.verdict === "unknown").slice(0, LIMIT);
const batches = [];
for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));

let done = 0;
for (let i = 0; i < batches.length; i += 3) {
  if (Date.now() > DEADLINE) {
    console.log(`[stop] time budget spent after ${done}/${todo.length}; rerun to continue`);
    break;
  }
  const group = batches.slice(i, i + 3);
  const results = await Promise.all(group.map((b) => classify(b).catch(() => null)));
  group.forEach((batch, gi) => {
    const verdicts = results[gi];
    for (const m of batch) {
      const v = verdicts && verdicts.find((x) => String(x.id) === String(m.id));
      if (v) {
        m.verdict = ["ok", "not_a_joke", "complaint", "actuality", "erotica"].includes(v.verdict)
          ? v.verdict
          : "unknown";
        m.reason = String(v.reason || "").slice(0, 120);
        m.rechecked = true;
      } else {
        m.verdict = "unknown";
        m.reason = "model omitted this id";
      }
    }
  });
  writeFileSync(POOL, JSON.stringify(pool, null, 1) + "\n", "utf8");
  done += group.reduce((n, b) => n + b.length, 0);
  const stats = {};
  for (const m of pool) stats[m.verdict || "unknown"] = (stats[m.verdict || "unknown"] || 0) + 1;
  console.log(`[${done}/${todo.length}] ${JSON.stringify(stats)}`);
}

const stats = {};
for (const m of pool) stats[m.verdict || "unknown"] = (stats[m.verdict || "unknown"] || 0) + 1;
console.log(`[done] ${JSON.stringify(stats)}`);
