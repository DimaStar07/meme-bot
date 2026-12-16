#!/usr/bin/env node
// Classify every pool joke as postable or not for the channel.
//
// The rule (from the channel owner):
//   KEEP  comedy: dialogue, characters, absurdity, wordplay, dark humour, ethnic
//         humour, profanity, jokes about politicians/presidents AS CHARACTERS,
//         jokes about historical figures.
//   DROP  "actuality": jokes whose punchline needs a real event of the last ~5
//         years (war, shelling, OSCE, sanctions, mobilisation, specific recent
//         news) — they read as stale news, not as jokes.
//   DROP  "complaint": jokes that are a grievance about current politics, laws,
//         corruption, officials, church/budget — a complaint dressed as a joke,
//         with no comic turn. Test: is there a punchline, or just "this is bad"?
//
// Output: data/pool-filter.json  { id: { verdict, reason } }
// Resume-safe: re-runs skip ids already classified.
//
// Usage: ZAI_KEY=... node scripts/classify-pool.mjs [--batch=12] [--limit=N]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const POOL = join(root, "data", "pool.json");
const OUT = join(root, "data", "pool-filter.json");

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
const BATCH = Number(args.batch || 12);
const CONCURRENCY = Number(args.concurrency || 4);
const LIMIT = args.limit ? Number(args.limit) : Infinity;
// Stop between batches instead of being killed mid-write. A run that ends on
// its own leaves a consistent file and a clear "rerun to continue" line.
const BUDGET_MIN = Number(args.budget || 0);
const DEADLINE = BUDGET_MIN ? Date.now() + BUDGET_MIN * 60 * 1000 : Infinity;

const SYSTEM = `Ты редактор юмористического Telegram-канала «Анекдотыч». Тебе дают анекдоты из архива anekdot.ru. Реши по каждому, годится ли он для канала.

ГОДИТСЯ (verdict "ok"):
- анекдоты с персонажами и диалогом: муж/жена, Вовочка, начальник, олигархи, врач, психиатр, Бэрримор;
- политики и президенты КАК ПЕРСОНАЖИ анекдота (Путин, Байден, Трамп пришли в бар) — нормально;
- исторические личности (Наполеон, Пётр I, Черчилль) — нормально;
- чёрный юмор, мат, пошлость, национальные и религиозные анекдоты, гомофобные, расистские — всё разрешено, это НЕ причина отбраковки;
- абсурд, игра слов, нелепые ситуации.

НЕ ГОДИТСЯ, verdict "actuality" — анекдот про РЕАЛЬНОЕ СОБЫТИЕ или НОВОСТЬ, а не про людей вообще:
- обстрелы, СВО, мобилизация, санкции, Дебальцево, Донбасс, ОБСЕ, теракты, перевороты, конкретные новости и цитаты из новостей;
- годы не важны: и 2014, и 2008, и 2021 — такие посты выглядят устаревшими и читаются как новость, а не как шутка.
Пример: «Из-за обстрелов Дебальцево ОБСЕ не может попасть в Дебальцево, чтобы зафиксировать, есть ли обстрелы. Это 5+!» — это actuality.

НЕ ГОДИТСЯ, verdict "complaint" — ЖАЛОБА на текущую политику/законы/коррупцию/чиновников, замаскированная под шутку:
- нет комической развязки, есть только «вот как плохо устроено»;
- сатира без персонажа и без панчлайна.
Примеры:
1) «Законы и логика по-российски: отбирать у садика здание в пользу церкви, потому что оно 90 лет назад принадлежало церкви — можно. А отобрать у олигарха завод — нельзя» — complaint.
2) «Когда в стране коррупции нет — микролитражки мчат по хайвеям. Когда коррупция — Бентли тащатся по бездорожью. Всё просто, брат» — complaint.
3) «В параллельной вселенной: на операции больным детям выделяют деньги из бюджета, а на гонорары футболистам собирают смс» — complaint.
КОНТРОЛЬНЫЙ ВОПРОС: если убрать политическую злободневность, останется ли шутка? Если нет — это complaint.
- ДЛИННАЯ ОБВИНИТЕЛЬНАЯ РЕЧЬ С ШУТЛИВОЙ КОНЦОВКОЙ — тоже complaint. Если почти весь текст это перечисление реальных бед (экономика в заднице, власть оторвалась от народа, силовики грабят, мораль упала), а в конце одна реплика «иди учить уроки» — это жалоба, а не анекдот. Панчлайн обязан быть сутью, а не заплаткой на конце тирады. Пример: «— Экономика в заднице... Зажравшиеся правители... Озверевшие силовики грабят граждан... — Женя, хватит читать газеты, иди учи уроки. — Так я и учу, нам задали упадок Римской империи» — complaint.

НЕ путать: анекдот «Встречаются два олигарха: — Я такого слона купил, он траву косит и детей в школу отвозит» — ГОДИТСЯ, олигархи тут просто персонажи, панчлайн про слона.

ПОЛИТИКИ И ГОСУДАРСТВЕННЫЕ ДЕЯТЕЛИ КАК ПЕРСОНАЖИ — ГОДИТСЯ. Анекдот «Путин, Байден и Трамп пришли в бар» — это шутка с персонажами, а не новость. Разница между "actuality" и "ok": actuality пересказывает СОБЫТИЕ, ok использует человека как фигуру в анекдоте.

Ответ — строго JSON-массив, без текста вокруг:
[{"id":"<id>","verdict":"ok|actuality|complaint","reason":"<до 12 слов по-русски>"}]`;

async function classify(batch) {
  const list = batch
    .map((j) => JSON.stringify({ id: j.id, text: j.text.slice(0, 900) }))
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
      if (start < 0 || end < 0) throw new Error("no JSON array in reply: " + text.slice(0, 200));
      const parsed = JSON.parse(text.slice(start, end + 1));
      if (!Array.isArray(parsed) || parsed.length === 0) throw new Error("empty array");
      return parsed;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  throw lastErr;
}

// --queue=<file> restricts the run to a pre-filtered list (e.g. only the gay
// candidates). The pool now holds ~30k jokes from several sites; sending all
// of them to the model costs hours, and non-gay ones can never be posted.
const SOURCE = args.queue ? join(root, args.queue) : POOL;
const pool = JSON.parse(readFileSync(SOURCE, "utf8").replace(/^\uFEFF/, ""));
const result = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};
// "unknown" means the model skipped the id (batch truncated, bad JSON). Those
// must be retried, otherwise a third of the pool stays permanently unpostable.
const todo = pool
  .filter((j) => !result[String(j.id)] || result[String(j.id)].verdict === "unknown")
  .slice(0, LIMIT);
console.log(`[start] pool ${pool.length}, classified ${Object.keys(result).length}, to do ${todo.length}`);

const batches = [];
for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));

let done = 0;
for (let i = 0; i < batches.length; i += CONCURRENCY) {
  if (Date.now() > DEADLINE) {
    console.log(`[stop] time budget spent after ${done}/${todo.length}; rerun to continue`);
    break;
  }
  const group = batches.slice(i, i + CONCURRENCY);
  const results = await Promise.all(group.map((b) => classify(b).catch(() => null)));
  group.forEach((batch, gi) => {
    const verdicts = results[gi];
    for (const j of batch) {
      const v = verdicts && verdicts.find((x) => String(x.id) === String(j.id));
      result[String(j.id)] = v
        ? {
            verdict: v.verdict === "ok" ? "ok" : v.verdict === "complaint" ? "complaint" : "actuality",
            reason: String(v.reason || "").slice(0, 120),
          }
        : { verdict: "unknown", reason: "model omitted this id" };
    }
  });
  writeFileSync(OUT, JSON.stringify(result, null, 1) + "\n", "utf8");
  done += group.reduce((n, b) => n + b.length, 0);
  const drop = Object.values(result).filter((v) => v.verdict !== "ok").length;
  console.log(`[${done}/${todo.length}] flagged total ${drop}`);}
console.log("[done]");
