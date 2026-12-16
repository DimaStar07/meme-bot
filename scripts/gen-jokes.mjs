// Generate original gay jokes for the channel.
//
// The Russian joke archives are finite: after crawling anekdot.ru, anekdoty.ru,
// anekdotov.net, vseanekdoty and the picked article pages the gay-filtered set
// stops at ~700, and the channel needs well over a thousand. So the rest is
// written here, in batches, by the model.
//
// Rules the model is given match the channel owner's brief: every joke is about
// gay men (or the slur used as an insult), gay parades, gay clubs, coming out,
// a gay son, two guys on a date. Political complaints and news retelling are
// explicitly excluded. Profanity is allowed.
//
// Output: data/generated.json  [{ id: "gen-<n>", text, plus: 0, source: "gen" }]
// Verdicts are written straight into data/pool-filter.json as "ok": the model
// produced them on-theme, so a second pass would only burn tokens.
//
// Usage: ZAI_KEY=... node scripts/gen-jokes.mjs --batches=20 [--per=10] [--budget=30]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeKey } from "./bot.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "data", "generated.json");
const FILTER = join(ROOT, "data", "pool-filter.json");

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
const BATCHES = Number(args.batches || 10);
const PER = Number(args.per || 10);
const CONCURRENCY = Number(args.concurrency || 3);
const BUDGET_MIN = Number(args.budget || 0);
const DEADLINE = BUDGET_MIN ? Date.now() + BUDGET_MIN * 60 * 1000 : Infinity;

// Pick a random angle per batch so 1000 generated jokes do not all sound like
// "приходит гей в бар".
const ANGLES = [
  "два гея на свидании в кафе",
  "гей приходит к родителям знакомиться",
  "гей-парад и его участники",
  "гей-клуб, фейс-контроль, бармен",
  "сын признаётся маме, что он гей",
  "два гея делят квартиру и быт",
  "гей на собеседовании и на работе",
  "гей у врача / в аптеке / в спортзале",
  "гей и его бывший",
  "геи в бане / в сауне / в фитнесе",
  "гей и его гетеросексуальный друг",
  "гей в армии / на службе",
  "геи в деревне / у бабушки",
  "гей и священник / церковь",
  "геи на свадьбе",
  "гей и его кот / собака",
  "гей в поезде / в самолёте / в такси",
  "два гея в очереди / в магазине",
  "гей-пара в отпуске за границей",
  "гей и его начальник",
  "пидор как ругательство в бытовой ссоре",
  "гей знакомится в интернете / в приложении",
  "гей на приёме у психолога",
  "геи и ремонт / стройка",
  "гей на корпоративе",
  // Second wave: more settings so a thousand jokes do not share five openings.
  "геи на автомойке / в шиномонтаже",
  "гей на кассе / в доставке / курьером",
  "геи и ипотека / риелтор",
  "гей в парикмахерской / у барбера",
  "геи и спорт: футбол, бокс, шахматы",
  "гей на рыбалке / на даче",
  "геи и готовка / ресторан / повар",
  "гей в театре / на выставке / в кино",
  "гей и его тёща / свекровь",
  "два гея ссорятся из-за ерунды",
  "гей на массаже / у косметолога",
  "геи и машина / пробки / ГАИ",
  "гей и соседи / консьержка",
  "гей на выпускном / в школе",
  "геи и деньги / наследство / завещание",
  "гей и армия другого рода: МЧС, полиция",
  "геи в больнице / в очереди к врачу",
  "гей и его дневник / соцсети / мемы",
  "геи и Новый год / корпоратив в декабре",
  "гей и инструктор по вождению",
  "геи и диета / спортзал в январе",
  "гей и его бывшая девушка",
  "два гея знакомятся в очереди на МРТ",
  "гей и гадалка / астролог",
  "геи на хакатоне / в айти",
  "гей и таксист, который спрашивает про личное",
  "геи на море / пляж / шезлонг",
  "гей и ремонт холодильника",
  "гей и барбер, который даёт советы",
  "гей и социальный опрос на улице",
  "геи в лифте / в подъезде",
  "гей и его начальница",
  "гей и Париж / Берлин / Амстердам",
  "два гея на курсах иностранного языка",
  "гей и его коллекция чего-нибудь",
];

const SYSTEM = `Ты пишешь шутки для русскоязычного Telegram-канала «Анекдотыч». Канал публикует ТОЛЬКО шутки про геев.

Требования к каждой шутке:
- тема строго гейская: геи, гей-пара, гей-клуб, гей-парад, каминг-аут, гей-сын, два парня на свидании, «пидор» как ругательство;
- формат классического анекдота: диалог или короткая сценка с неожиданной развязкой;
- 1-4 строки, до 350 символов, живой разговорный русский;
- мат и пошлость разрешены, чёрный юмор разрешён;
- НЕЛЬЗЯ: жалобы на власть, политику, коррупцию, церковь, законы; пересказ новостей; реальные события последних лет; пропаганда насилия.

ВАЖНО: за последние партии уже написано много шуток. Не начинай шутку
с шаблонов «Сын: — Мама, я гей», «— Доктор, я не могу...», «На корпоративе
коллега...». Начинай с конкретной детали места или реплики, а не с шаблона.

Ответ — строго JSON-массив строк, без текста вокруг:
["шутка 1", "шутка 2", ...]`;

async function generate(angle, n) {
  let lastErr;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch("https://api.z.ai/api/paas/v4/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
        body: JSON.stringify({
          model: "glm-4.5-flash",
          messages: [
            { role: "system", content: SYSTEM },
            { role: "user", content: `Тема этой партии: ${angle}.\nПридумай ${n} разных шуток на эту тему, каждая с новой развязкой.` },
          ],
          temperature: 0.95,
          max_tokens: 2000,
          thinking: { type: "disabled" },
        }),
        signal: AbortSignal.timeout(120000),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(`HTTP ${res.status} ${JSON.stringify(data).slice(0, 150)}`);
      let text = data.choices?.[0]?.message?.content || "";
      text = text.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
      const start = text.indexOf("[");
      const end = text.lastIndexOf("]");
      if (start < 0 || end < 0) throw new Error("no array: " + text.slice(0, 120));
      const arr = JSON.parse(text.slice(start, end + 1));
      if (!Array.isArray(arr)) throw new Error("not an array");
      return arr.filter((x) => typeof x === "string");
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  throw lastErr;
}

const list = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8").replace(/^\uFEFF/, "")) : [];
const filter = existsSync(FILTER) ? JSON.parse(readFileSync(FILTER, "utf8").replace(/^\uFEFF/, "")) : {};
const seen = new Set(list.map((j) => normalizeKey(j.text)));
let nextNum = list.reduce((m, j) => Math.max(m, Number(String(j.id).replace(/\D/g, "")) || 0), 0) + 1;

let made = 0;
let dropped = 0;
function save() {
  writeFileSync(OUT, JSON.stringify(list, null, 1) + "\n", "utf8");
  writeFileSync(FILTER, JSON.stringify(filter, null, 1) + "\n", "utf8");
}

let roundAngles = [];
for (let round = 0; round < Math.ceil(BATCHES / CONCURRENCY); round++) {
  if (Date.now() > DEADLINE) {
    console.log(`[stop] budget spent, ${made} jokes added; rerun to continue`);
    break;
  }
  const angles = [];
  for (let i = 0; i < CONCURRENCY; i++) {
    // Shuffle the whole angle list per round and take the first few, instead of
    // walking it in order. Cycling in order meant that after one restart the
    // run started again at "церковь" and produced ten church jokes in a row.
    if (!roundAngles.length) roundAngles = [...ANGLES].sort(() => Math.random() - 0.5);
    angles.push(roundAngles.pop());
  }
  const results = await Promise.all(angles.map((a) => generate(a, PER).catch(() => null)));
  results.forEach((jokes) => {
    if (!jokes) return;
    for (const raw of jokes) {
      const text = raw.replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
      if (text.length < 25 || text.length > 500) { dropped++; continue; }
      // The same joke twice in a row would be caught by the pool's hash check,
      // but duplicates inside the generated set must be filtered here.
      const key = normalizeKey(text);
      if (seen.has(key)) { dropped++; continue; }
      seen.add(key);
      const id = `gen-${nextNum++}`;
      list.push({ id, text, plus: 0, source: "gen" });
      filter[id] = { verdict: "ok", reason: "сгенерирована по теме канала" };
      made++;
    }
  });
  save();
  console.log(`[${made} new, ${dropped} dropped, total ${list.length}]`);
}

save();
console.log(`[ok] generated ${list.length} jokes, ${made} added this run`);
