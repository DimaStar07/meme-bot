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

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);
const BATCH = Number(args.batch || 10);
const LIMIT = args.limit ? Number(args.limit) : Infinity;

const SYSTEM = `Ты редактор юмористического Telegram-канала «Анекдотыч». Тебе дают распознанный текст с картинок-мемов. Реши, годится ли мем для канала.

ГОДИТСЯ (verdict "ok"):
- бытовые, животные, работа, семья, абсурд, чёрный юмор, мат, пошлость, национальные стереотипы;
- реальные люди и политики КАК ПЕРСОНАЖИ картинки;
- просто смешная ситуация на картинке.

НЕ ГОДИТСЯ:
- "complaint" — жалоба на политику/законы/коррупцию/церковь/бюджет без комической развязки;
- "actuality" — пересказ реальной новости (СВО, обстрелы, санкции, мобилизация, выборы, конкретные события);
- текст на картинке неразборчив или пустой — тогда "ok" только если это явно картинка-шутка.
- эротика и обнажёнка — "erotica".

Ответ — строго JSON-массив, без текста вокруг:
[{"id":"<id>","verdict":"ok|complaint|actuality|erotica","reason":"<до 10 слов по-русски>"}]`;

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

const pool = JSON.parse(readFileSync(POOL, "utf8").replace(/^\uFEFF/, ""));
let candidates = pool.filter((m) => m.verdict === "unknown" && m.ocr_done);

// Pass 1: keyword screen. Anything political in the caption never reaches the model.
for (const m of candidates) {
  if (m.text && isPolitical(m.text)) {
    m.verdict = "complaint";
    m.reason = "политика в тексте картинки";
  }
}
candidates = candidates.filter((m) => m.verdict === "unknown");
console.log(`[start] ${candidates.length} memes to classify`);

// Textless pictures: votes are the only signal, and only for pictures from the
// flagged feeds. An archive picture with no recognised caption cannot be
// screened at all, so it is dropped rather than guessed at.
const textless = candidates.filter((m) => !m.text || m.text.length < 8);
for (const m of textless) {
  if (m.trusted && m.votes >= 10) {
    m.verdict = "ok";
    m.reason = "картинка без текста из отфильтрованной ленты";
  } else {
    m.verdict = "actuality";
    m.reason = m.trusted ? `без текста, мало голосов (${m.votes})` : "без текста, источник без фильтра";
  }
}

// No model key: decide by votes. Everything political was already removed above.
if (!HAVE_MODEL) {
  const rest = candidates.filter((m) => m.verdict === "unknown");
  for (const m of rest) {
    const min = m.trusted ? 8 : 20;
    if (m.votes >= min) {
      m.verdict = "ok";
      m.reason = `без модели: ${m.votes} голосов`;
    } else {
      m.verdict = "actuality";
      m.reason = `без модели: мало голосов (${m.votes})`;
    }
  }
  writeFileSync(POOL, JSON.stringify(pool, null, 1) + "\n", "utf8");
  const stats = {};
  for (const m of pool) stats[m.verdict || "unknown"] = (stats[m.verdict || "unknown"] || 0) + 1;
  console.log(`[done, no model] ${JSON.stringify(stats)}`);
  process.exit(0);
}

const todo = candidates.filter((m) => m.verdict === "unknown").slice(0, LIMIT);
const batches = [];
for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));

let done = 0;
for (let i = 0; i < batches.length; i += 3) {
  const group = batches.slice(i, i + 3);
  const results = await Promise.all(group.map((b) => classify(b).catch(() => null)));
  group.forEach((batch, gi) => {
    const verdicts = results[gi];
    for (const m of batch) {
      const v = verdicts && verdicts.find((x) => String(x.id) === String(m.id));
      if (v) {
        m.verdict = ["ok", "complaint", "actuality", "erotica"].includes(v.verdict) ? v.verdict : "unknown";
        m.reason = String(v.reason || "").slice(0, 120);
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
