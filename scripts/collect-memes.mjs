// Collect picture memes from anekdot.ru into data/memes/pool.json.
//
// Two sources with different trust levels:
//
//   A. flagged feeds (trusted: true)
//      /last/mem_non_burning/  — the site's own "без политики" flag
//      /last/mem_non_erotica/  — "без эротики"
//      A meme present in BOTH is already screened by anekdot.ru's moderators.
//      These feeds only show a couple of days, so this source keeps dripping.
//
//   B. "best of this day in past years" archive (trusted: false)
//      /best/mem/<MMDD>/ — ~6 top memes per calendar day across 2019-2026,
//      so 366 pages give a few thousand pictures. No flags, which is why
//      a textless picture from here is never posted: OCR is the only screen.
//
// Records accumulate by id and are never dropped. `verdict` stays "unknown"
// until scripts/classify-memes.mjs has read the record.
//
// Output: data/memes/pool.json [{ id, img, votes, w, h, text, trusted, verdict }]
//
// Usage: node scripts/collect-memes.mjs [--min-votes=3] [--archive] [--months=1,2]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = join(ROOT, "data", "memes");
const POOL = join(DIR, "pool.json");

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);
const MIN_VOTES = Number(args["min-votes"] || 3);
const WITH_ARCHIVE = Boolean(args.archive);
const MONTHS = args.months ? String(args.months).split(",").map(Number) : null;

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

async function page(url) {
  const res = await fetch(url, { headers: { "user-agent": UA, referer: "https://www.anekdot.ru/" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return await res.text();
}

function parse(html) {
  const boxes = html.split('<div class="topicbox"').slice(1);
  const items = [];
  for (const b of boxes) {
    const id = (b.match(/data-id="(\d+)"/) || [])[1];
    const img = (b.match(/<img[^>]+src="([^"]+)"/) || [])[1];
    if (!id || !img || !/caricatures/.test(img)) continue;
    const votes = (b.match(/<div class="num">(-?\d+)<\/div>/) || [])[1];
    const w = (b.match(/data-width="(\d+)"/) || [])[1];
    const h = (b.match(/data-height="(\d+)"/) || [])[1];
    items.push({ id, img, votes: Number(votes) || 0, w: Number(w) || 0, h: Number(h) || 0 });
  }
  return items;
}

function daysOfYear() {
  const out = [];
  for (let m = 1; m <= 12; m++) {
    for (let d = 1; d <= 31; d++) {
      const dt = new Date(Date.UTC(2024, m - 1, d)); // leap year covers 02-29
      if (dt.getUTCMonth() !== m - 1) continue;
      out.push(String(m).padStart(2, "0") + String(d).padStart(2, "0"));
    }
  }
  return out;
}

mkdirSync(DIR, { recursive: true });
const pool = existsSync(POOL) ? JSON.parse(readFileSync(POOL, "utf8").replace(/^\uFEFF/, "")) : [];
const byId = new Map(pool.map((m) => [String(m.id), m]));

function add(m, trusted) {
  const old = byId.get(m.id);
  if (old) {
    // A meme first seen in the un-flagged archive becomes trusted once the
    // flagged feed also carries it.
    if (trusted) old.trusted = true;
    if (!old.img) old.img = m.img;
    return 0;
  }
  byId.set(m.id, { ...m, text: "", trusted, verdict: "unknown" });
  return 1;
}

// --- A. flagged feeds -----------------------------------------------------
let added = 0;
let flaggedCandidates = 0;
try {
  const [safe, clean] = await Promise.all([
    page("https://www.anekdot.ru/last/mem_non_burning/"),
    page("https://www.anekdot.ru/last/mem_non_erotica/"),
  ]);
  const a = parse(safe);
  const b = new Set(parse(clean).map((m) => m.id));
  const both = a.filter((m) => b.has(m.id) && m.votes >= MIN_VOTES);
  flaggedCandidates = both.length;
  for (const m of both) added += add(m, true);
} catch (err) {
  console.log(`[warn] flagged feeds: ${err.message}`);
}

// --- B. best-of-past-years archive ---------------------------------------
let archivePages = 0;
let archiveFound = 0;
if (WITH_ARCHIVE) {
  const days = daysOfYear().filter((dd) => !MONTHS || MONTHS.includes(Number(dd.slice(0, 2))));
  for (const dd of days) {
    let items;
    try {
      items = parse(await page(`https://www.anekdot.ru/best/mem/${dd}/`));
    } catch (err) {
      console.log(`[warn] archive ${dd}: ${err.message}`);
      continue;
    }
    archivePages++;
    const fresh = items.filter((m) => m.votes >= MIN_VOTES);
    archiveFound += fresh.length;
    for (const m of fresh) added += add(m, false);
    await new Promise((r) => setTimeout(r, 200));
    if (archivePages % 40 === 0) {
      writeFileSync(POOL, JSON.stringify([...byId.values()].sort((x, y) => y.votes - x.votes), null, 1) + "\n", "utf8");
      console.log(`[progress] ${archivePages}/${days.length} archive pages, ${byId.size} memes`);
    }
  }
}

const all = [...byId.values()].sort((x, y) => y.votes - x.votes);
writeFileSync(POOL, JSON.stringify(all, null, 1) + "\n", "utf8");

const stats = {};
for (const m of all) stats[m.verdict || "unknown"] = (stats[m.verdict || "unknown"] || 0) + 1;
console.log(
  `[ok] memes pool: ${all.length} (+${added}); flagged feed ${flaggedCandidates} candidates, ` +
    `archive ${archivePages} pages / ${archiveFound} items. verdicts ${JSON.stringify(stats)}`
);
