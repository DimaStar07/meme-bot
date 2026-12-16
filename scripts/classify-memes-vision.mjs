// Classify meme PICTURES with a vision model instead of OCR text.
//
// The text classifier only sees the caption OCR extracted, which for a picture
// meme is often garbage ("‘Чо Фот04 СЛКДЕР..."), so almost everything lands in
// "not_a_joke". A vision model reads the actual picture and answers the only
// question that matters: is this a gay-themed joke, and is it safe to post.
//
// Usage: ZAI_KEY=... node scripts/classify-memes-vision.mjs --batch=5 --budget=20
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const POOL = join(ROOT, "data", "memes", "pool.json");
const KEY = process.env.ZAI_KEY;
if (!KEY) {
  console.error("[error] ZAI_KEY is required");
  process.exit(1);
}

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);
const BATCH = Number(args.batch || 5);
const CONCURRENCY = Number(args.concurrency || 2);
const BUDGET_MIN = Number(args.budget || 0);
const DEADLINE = BUDGET_MIN ? Date.now() + BUDGET_MIN * 60 * 1000 : Infinity;
const SOURCE = args.source || "";

const SYSTEM = `Ты редактор Telegram-канала «Гей-анекдоты». Канал публикует ТОЛЬКО картинки-шутки про геев.

Смотри на картинку и решай, годится ли она.

"ok" — на картинке есть шутка (мем, подпись, комикс, кадр) И тема гейская:
геи, гей-пара, гей-клуб, гей-парад, каминг-аут, два парня, «пидор» как
ругательство, лесбиянки, однополая любовь. Мат и пошлость разрешены.

"not_gay" — картинка смешная, но тема не гейская (коты, начальник, тёща).

"not_a_joke" — нет шутки: фото, скриншот без панчлайна, реклама, пустая
картинка, нечитаемый текст.

"erotica" — обнажённые тела, гениталии, откровенный секс.

"political" — жалоба на власть, политику, коррупцию, церковь; новость.

"offensive" — насилие, расизм, нацизм, оскорбление по национальности или
религии как СУТЬ картинки (просто мат — не повод отбраковывать).

Ответ — строго JSON-объект, без текста вокруг:
{"verdict":"ok|not_gay|not_a_joke|erotica|political|offensive","reason":"<до 10 слов по-русски>"}`;

const pool = JSON.parse(readFileSync(POOL, "utf8").replace(/^\uFEFF/, ""));

// Only local pictures: a remote URL would need a download and a public URL for
// the model, and the local pool is the bulk of the material anyway.
const todo = pool
  .filter((m) => m.img && !/^https?:/i.test(m.img))
  .filter((m) => !SOURCE || String(m.source || "").startsWith(SOURCE))
  .filter((m) => !m.vision_verdict)
  .slice(0, Number(args.limit || Infinity));
console.log(`[start] ${todo.length} pictures to read`);

function dataUrl(path) {
  const buf = readFileSync(join(ROOT, path));
  const ext = (path.match(/\.(\w+)$/) || [])[1] || "jpg";
  const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "gif" ? "image/gif" : "image/jpeg";
  return `data:${mime};base64,${buf.toString("base64")}`;
}

async function classify(m) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch("https://api.z.ai/api/paas/v4/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
        body: JSON.stringify({
          model: "glm-4.5v",
          messages: [
            { role: "system", content: SYSTEM },
            {
              role: "user",
              content: [
                { type: "image_url", image_url: { url: dataUrl(m.img) } },
                { type: "text", text: "Оцени картинку для канала." },
              ],
            },
          ],
          temperature: 0.1,
          max_tokens: 200,
          thinking: { type: "disabled" },
        }),
        signal: AbortSignal.timeout(120000),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(`HTTP ${res.status} ${JSON.stringify(data).slice(0, 150)}`);
      let text = data.choices?.[0]?.message?.content || "";
      text = text.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
      const s = text.indexOf("{");
      const e = text.lastIndexOf("}");
      if (s < 0 || e < 0) throw new Error("no JSON object: " + text.slice(0, 120));
      return JSON.parse(text.slice(s, e + 1));
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  throw lastErr;
}

// Same lesson as with OCR: never save a whole in-memory snapshot. Re-read and
// merge only the vision fields, keyed by id.
function save(results) {
  const current = JSON.parse(readFileSync(POOL, "utf8").replace(/^\uFEFF/, ""));
  const byId = new Map(current.map((m) => [String(m.id), m]));
  let applied = 0;
  for (const [id, fields] of results) {
    const m = byId.get(id);
    if (!m) continue;
    Object.assign(m, fields);
    // A vision verdict is authoritative: it replaced the OCR guess.
    m.verdict = fields.vision_verdict;
    m.reason = fields.vision_reason;
    applied++;
  }
  writeFileSync(POOL, JSON.stringify(current, null, 1) + "\n", "utf8");
  return applied;
}

let done = 0;
const counts = {};
for (let i = 0; i < todo.length; i += BATCH) {
  if (Date.now() > DEADLINE) {
    console.log(`[stop] budget spent after ${done}/${todo.length}`);
    break;
  }
  const chunk = todo.slice(i, i + BATCH);
  const results = [];
  for (let j = 0; j < chunk.length; j += CONCURRENCY) {
    const group = chunk.slice(j, j + CONCURRENCY);
    const got = await Promise.all(group.map((m) => classify(m).catch(() => null)));
    group.forEach((m, k) => {
      const r = got[k];
      if (!r) return;
      results.push([
        String(m.id),
        { vision_verdict: String(r.verdict || "not_a_joke"), vision_reason: String(r.reason || "").slice(0, 120) },
      ]);
    });
  }
  save(new Map(results));
  for (const [id, f] of results) counts[f.vision_verdict] = (counts[f.vision_verdict] || 0) + 1;
  done += results.length;
  console.log(`[${done}/${todo.length}] ${JSON.stringify(counts)}`);
}
console.log("[done]");
