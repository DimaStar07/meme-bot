// Tone filter for gay jokes: the channel should make fun WITH gays, not
// condemn them. The owner's instruction (18.12.2026): "шутки про геев какие-то
// осуждающие, нужно чтобы было наоборот".
//
// We keep jokes where being gay is normal, funny, desirable, or the joke is
// about us/our side (gay protagonists, gay couples, pride, coming out with a
// happy punchline, "пидор" as self-irony or harmless banter).
// We drop jokes whose punchline is "gays are disgusting/immoral/pathetic",
// wish violence, or use "пидор/гомик" as a plain insult against a person
// without any gay character or twist.
//
// Output: data/tone.json { "<id>": { tone: "pro" | "anti" | "unknown", reason } }
// Resume-safe. Usage: ZAI_KEY=... node scripts/classify-tone.mjs [--batch=12]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isGayJoke, isPolitical } from "./bot.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const KEY = (process.env.ZAI_KEY || "").trim();
if (!KEY) {
  console.error("[error] ZAI_KEY is required");
  process.exit(1);
}
const OUT = join(ROOT, "data", "tone.json");
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);
const BATCH = Number(args.batch || 12);
const CONCURRENCY = Number(args.concurrency || 4);
const LIMIT = args.limit ? Number(args.limit) : Infinity;
const BUDGET_MIN = Number(args.budget || 0);
const DEADLINE = BUDGET_MIN ? Date.now() + BUDGET_MIN * 60 * 1000 : Infinity;

const SYSTEM = `Ты редактор ЛГБТ-юмористического Telegram-канала «Гей-анекдоты | Ироничный лось». Канал дружелюбен к геям: шутки могут быть пошлыми, чёрными, с матом, могут называть «пидор» — но смеяться канал должен ВМЕСТЕ с геями, а не ОСУЖДАТЬ их.

Классифицируй анекдот:
verdict "pro" — годится:
- геи/лесбиянки/транс — главные герои, с ними шутят по-доброму, они нормальные люди;
- гей-парад, гей-клуб, каминг-аут, гей-пара, свидание двух парней — с юмором без морализаторства;
- «пидор» как ругательство в шутке-перебранке/абсурде, где нет осуждения гомосексуальности как таковой (например, «все волки пидарасы»);
- самоирония, ирония над гомофобами, над «натуралами», над неловкостью ситуации;
- просто смешная шутка, где гей упомянут нейтрально или с симпатией.

verdict "anti" — НЕ годится:
- панчлайн в том, что «геи — мерзость/аморальные/больные/уроды»;
- призыв к насилию, избиению, убийству геев, «лечить» их;
- «пидор/гомик» как простое обзывательство, цель шутки — показать, что быть геем стыдно/плохо;
- против гей-парадов/гей-браков с морализаторством;
- шутки, где единственный смысл — оскорбить гея.

Если сомневаешься между pro и anti — выбирай pro, только явное осуждение считай anti.

Ответ строго JSON-массив без текста вокруг:
[{"id":"<id>","tone":"pro|anti","reason":"<до 10 слов по-русски>"}]`;

async function classify(batch) {
  const list = batch.map((j) => JSON.stringify({ id: j.id, text: j.text.slice(0, 900) })).join("\n");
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
          max_tokens: 2500,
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
      if (start < 0 || end < 0) throw new Error("no JSON array: " + text.slice(0, 120));
      const parsed = JSON.parse(text.slice(start, end + 1));
      if (!Array.isArray(parsed) || !parsed.length) throw new Error("empty array");
      return parsed;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  throw lastErr;
}

const pool = JSON.parse(readFileSync(join(ROOT, "data", "pool.json"), "utf8").replace(/^\uFEFF/, ""));
const filter = JSON.parse(readFileSync(join(ROOT, "data", "pool-filter.json"), "utf8").replace(/^\uFEFF/, ""));
const result = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8").replace(/^\uFEFF/, "")) : {};

const todo = pool
  .filter((j) => !/^gen-/.test(String(j.id)))
  .filter((j) => (filter[String(j.id)] || {}).verdict === "ok")
  .filter((j) => isGayJoke(j.text) && !isPolitical(j.text))
  .filter((j) => !result[String(j.id)] || result[String(j.id)].tone === "unknown")
  .slice(0, LIMIT);

console.log(`[start] tone to do: ${todo.length}`);

const batches = [];
for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
let done = 0;
for (let i = 0; i < batches.length; i += CONCURRENCY) {
  if (Date.now() > DEADLINE) {
    console.log(`[stop] budget after ${done}/${todo.length}`);
    break;
  }
  const group = batches.slice(i, i + CONCURRENCY);
  const results = await Promise.all(group.map((b) => classify(b).catch(() => null)));
  group.forEach((batch, gi) => {
    const verdicts = results[gi];
    for (const j of batch) {
      const v = verdicts && verdicts.find((x) => String(x.id) === String(j.id));
      result[String(j.id)] = v
        ? { tone: v.tone === "anti" ? "anti" : "pro", reason: String(v.reason || "").slice(0, 120) }
        : { tone: "unknown", reason: "model omitted this id" };
    }
  });
  writeFileSync(OUT, JSON.stringify(result, null, 1) + "\n", "utf8");
  done += group.reduce((n, b) => n + b.length, 0);
  const anti = Object.values(result).filter((v) => v.tone === "anti").length;
  console.log(`[${done}/${todo.length}] anti total ${anti}`);
}
console.log("[done]");
