// Collect picture memes from anekdot.ru into data/memes/pool.json.
//
// Source: the intersection of two anekdot.ru feeds that already carry the
// site's own moderation flags:
//   /last/mem_non_burning/   — "без политики"
//   /last/mem_non_erotica/   — "без эротики"
// A meme that is in both is neither current politics nor erotica, which is
// exactly the channel's rule. This is deliberately NOT the "best of past years"
// archives: those pages have no flags, and sorting politics out of them by eye
// is not something a script can do.
//
// The feeds only show the last couple of days, so the list has to be collected
// repeatedly (tick.yml dispatches this once a day). Records accumulate by id.
//
// Output: data/memes/pool.json  [{ id, img, votes, w, h, text, verdict }]
//   text    — OCR of the picture, filled locally by tools/ocr-batch.ps1
//   verdict — ok | complaint | actuality | unknown (scripts/classify-memes.mjs)
//
// Usage: node scripts/collect-memes.mjs [--min-votes=3]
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

mkdirSync(DIR, { recursive: true });
const pool = existsSync(POOL) ? JSON.parse(readFileSync(POOL, "utf8").replace(/^\uFEFF/, "")) : [];
const byId = new Map(pool.map((m) => [String(m.id), m]));

const [safe, clean] = await Promise.all([
  page("https://www.anekdot.ru/last/mem_non_burning/"),
  page("https://www.anekdot.ru/last/mem_non_erotica/"),
]);
const a = parse(safe);
const b = new Set(parse(clean).map((m) => m.id));
const both = a.filter((m) => b.has(m.id) && m.votes >= MIN_VOTES);

let added = 0;
for (const m of both) {
  if (byId.has(m.id)) continue;
  byId.set(m.id, { ...m, text: "", verdict: "unknown" });
  added++;
}

const all = [...byId.values()].sort((x, y) => y.votes - x.votes);
writeFileSync(POOL, JSON.stringify(all, null, 1) + "\n", "utf8");

const stats = {};
for (const m of all) stats[m.verdict || "unknown"] = (stats[m.verdict || "unknown"] || 0) + 1;
console.log(
  `[ok] memes pool: ${all.length} (+${added} new from ${both.length} candidates). verdicts ${JSON.stringify(stats)}`
);
