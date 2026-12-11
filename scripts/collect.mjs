// Собирает анекдоты с рейтингами с anekdot.ru:
//  - архив /best/anekdot/MMDD/ за все 366 дат года
//  - сегодняшний основной выпуск с главной страницы
// Пулы пишутся в data/all-scraped.json (всё скачанное) и data/jokes.json (топ N).
//
// Использование:
//   node scripts/collect.mjs --limit=1000
//   node scripts/collect.mjs --limit=1000 --refill
import fs from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isPolitical, normalizeKey } from "./bot.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = join(ROOT, "data");
const ALL_PATH = join(DATA_DIR, "all-scraped.json");
const JOKES_PATH = join(DATA_DIR, "jokes.json");

const UA = "Mozilla/5.0 (compatible; anekdot-collector/1.0)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const args = process.argv.slice(2);
const limitArg = args.find((a) => a.startsWith("--limit="));
const LIMIT = limitArg ? Math.max(1, parseInt(limitArg.split("=")[1], 10) || 1000) : 1000;
const REFILL = args.includes("--refill");

// ---- разбор HTML (та же логика, что в проверенном scrape-probe.mjs) ----
function decode(s) {
  const map = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&nbsp;": " ", "&laquo;": "«", "&raquo;": "»", "&mdash;": "—", "&ndash;": "–", "&hellip;": "…" };
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&[a-z]+;/gi, (m) => map[m.toLowerCase()] ?? m);
}

function stripHtml(s) {
  return decode(s.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, " "))
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function fetchPage(url) {
  for (let i = 1; i <= 3; i++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(25000) });
      if (res.status === 404) return { status: 404, html: null };
      if (!res.ok) throw new Error("HTTP " + res.status);
      return { status: res.status, html: await res.text() };
    } catch (e) {
      if (i === 3) return { status: 0, html: null, err: e.message };
      await sleep(1200);
    }
  }
}

// dateFromUrl: MMDD из адреса архива; fallbackDate: дата для главной (нет title).
// Архив: <div class="text">..</div><div class="votingbox">..
// Главная: <div class="text">..</div><div class="text-info2">..
function parseJokes(html, dateFromUrl, fallbackDate = "") {
  const out = [];
  const chunks = html.split('<div class="topicbox"');
  for (let i = 1; i < chunks.length; i++) {
    const c = chunks[i];
    const idm = c.match(/data-id="(\d+)"/);
    if (!idm) continue;
    // The text block is a flat <div class="text">...</div>; after it may come
    // <div class="tags"> (category links) and <div class="votingbox">. Match the
    // first closing tag, otherwise tags leak into the joke text.
    const textm = c.match(/<div class="text">([\s\S]*?)<\/div>/);
    if (!textm) continue; // картинки/мемы без текста
    if (/<img/i.test(textm[1])) continue;
    const rm = c.match(/data-r="(\d+);(\d+);(\d+);(\d+)"/);
    if (!rm) continue;
    const text = stripHtml(textm[1]);
    if (!text || text.length < 25 || text.length > 1200) continue;
    if (/читать дальше/i.test(text)) continue;
    if (!/[а-яё]/i.test(text)) continue;
    const tm = c.match(/<p class="title">[\s\S]*?<a [^>]*>([^<]+)<\/a>/);
    out.push({
      id: idm[1],
      text,
      plus: parseInt(rm[1], 10),
      minus: parseInt(rm[4], 10),
      date: (tm && tm[1].trim()) || dateFromUrl || fallbackDate,
      url: `https://www.anekdot.ru/id/${idm[1]}/`,
    });
  }
  return out;
}

function allDates() {
  const out = [];
  const pad = (n) => String(n).padStart(2, "0");
  const daysIn = (m) => new Date(2024, m, 0).getDate(); // 2024 високосный
  for (let m = 1; m <= 12; m++) for (let d = 1; d <= daysIn(m); d++) out.push(pad(m) + pad(d));
  return out; // 366
}

function loadAll() {
  if (!fs.existsSync(ALL_PATH)) return [];
  const raw = JSON.parse(fs.readFileSync(ALL_PATH, "utf8"));
  return Array.isArray(raw) ? raw : [];
}

// Дедоп по id + нормализованному тексту + фильтры. Возвращает {kept, filteredPolitical}.
function buildPool(items) {
  const byId = new Map();
  for (const it of items) if (!byId.has(it.id)) byId.set(it.id, it);
  const uniq = [...byId.values()];

  const seenText = new Set();
  const kept = [];
  let filteredPolitical = 0;
  let dupText = 0;
  for (const it of uniq) {
    if (isPolitical(it.text)) { filteredPolitical++; continue; }
    const key = normalizeKey(it.text);
    if (seenText.has(key)) { dupText++; continue; }
    seenText.add(key);
    kept.push(it);
  }
  kept.sort((a, b) => b.plus - a.plus || b.minus - a.minus);
  return { kept, filteredPolitical, dupText, uniq: uniq.length };
}

async function fetchMainJokes() {
  const main = await fetchPage("https://www.anekdot.ru/");
  const mToday = new Date();
  const today = `${String(mToday.getDate()).padStart(2, "0")}.${String(mToday.getMonth() + 1).padStart(2, "0")}.${mToday.getFullYear()}`;
  const fresh = main.html ? parseJokes(main.html, null, today) : [];
  console.log(`main ${main.status} jokes=${fresh.length}`);
  return fresh;
}

async function scrapeAll() {
  const dates = allDates();
  const collected = [];
  let n = 0;
  for (const d of dates) {
    n++;
    const url = `https://www.anekdot.ru/best/anekdot/${d}/`;
    const r = await fetchPage(url);
    const jokes = r.html ? parseJokes(r.html, d) : [];
    collected.push(...jokes);
    const ids = new Set(collected.map((x) => x.id));
    console.log(`${d} ${r.status} jokes=${jokes.length} total=${collected.length} unique=${ids.size}`);
    await sleep(300 + Math.floor(Math.random() * 100));
  }
  // сегодняшние с главной
  collected.push(...(await fetchMainJokes()));
  console.log(`total=${collected.length} unique=${new Set(collected.map((x) => x.id)).size}`);
  return collected;
}

function writeJson(path, data) {
  fs.mkdirSync(dirname(path), { recursive: true });
  fs.writeFileSync(path, JSON.stringify(data, null, 1) + "\n", "utf8");
}

async function main() {
  let all;
  if (REFILL) {
    all = loadAll();
    if (!all.length) {
      console.error("--refill: data/all-scraped.json пуст или отсутствует, собираю с нуля");
      all = await scrapeAll();
    } else {
      console.log(`--refill: использую ${all.length} уже скачанных анекдотов, сеть не трогаю`);
    }
  } else {
    all = await scrapeAll();
  }

  writeJson(ALL_PATH, all);

  const { kept, filteredPolitical, dupText, uniq } = buildPool(all);
  const top = kept.slice(0, LIMIT);
  writeJson(JOKES_PATH, top);

  console.log("---");
  console.log(`всего скачано: ${all.length}`);
  console.log(`уникальных по id: ${uniq}`);
  console.log(`отсеяно политикой: ${filteredPolitical}`);
  console.log(`отсеяно как текстовые дубли: ${dupText}`);
  console.log(`осталось после фильтров: ${kept.length}`);
  console.log(`записано в jokes.json: ${top.length} (лимит ${LIMIT})`);
  if (top.length < LIMIT) console.log(`ВНИМАНИЕ: анекдотов меньше лимита на ${LIMIT - top.length}`);
}

main().catch((e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});
