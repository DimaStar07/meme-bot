// Merge a collected extra archive (search-gay.json) into data/pool.json.
//
// Dedup is by id and by normalized text: the search crawl and the category
// crawl overlap a lot, and the same anecdote also arrives with different
// dashes/quotes. New entries are left with NO verdict (unknown) so
// classify-pool.mjs decides what is postable — loadPool() ignores "unknown".
//
// Usage: node scripts/merge-extra.mjs --file=data/search-gay.json [--verdict=ok]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { isGayJoke, isPolitical, normalizeKey } from "./bot.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);
const FILE = String(args.file || "data/search-gay.json");
const FORCE_VERDICT = args.verdict ? String(args.verdict) : null;

const srcPath = join(ROOT, FILE);
if (!existsSync(srcPath)) {
  console.error(`[error] not found: ${srcPath}`);
  process.exit(1);
}
const incoming = JSON.parse(readFileSync(srcPath, "utf8").replace(/^\uFEFF/, ""));
const poolPath = join(ROOT, "data", "pool.json");
const filterPath = join(ROOT, "data", "pool-filter.json");
const pool = JSON.parse(readFileSync(poolPath, "utf8").replace(/^\uFEFF/, ""));
const filter = existsSync(filterPath)
  ? JSON.parse(readFileSync(filterPath, "utf8").replace(/^\uFEFF/, ""))
  : {};

const haveId = new Set(pool.map((j) => String(j.id)));
const seenText = new Set(pool.map((j) => normalizeKey(j.text)));

let added = 0;
let dupId = 0;
let dupText = 0;
let notGay = 0;
let political = 0;
let garbage = 0;

for (const j of incoming) {
  const id = String(j.id);
  if (haveId.has(id)) {
    dupId++;
    continue;
  }
  const text = String(j.text || "").trim();
  if (!text) continue;
  // Leftovers of old site markup/tags that leak into the text ("...судья.геи19").
  // These are not part of the joke and look broken in a post.
  if (/(?:^|\s)геи\s*\d+\s*$|\bВасиль\s+Лукаш\b/i.test(text)) {
    garbage++;
    continue;
  }
  if (!isGayJoke(text)) {
    notGay++;
    continue;
  }
  if (isPolitical(text)) {
    political++;
    continue;
  }
  const key = normalizeKey(text);
  if (seenText.has(key)) {
    dupText++;
    continue;
  }
  seenText.add(key);
  haveId.add(id);
  pool.push({
    id,
    text,
    plus: Number(j.plus) || 0,
    url: j.url || "",
    source: j.source || basename(FILE, ".json"),
  });
  if (FORCE_VERDICT) {
    filter[id] = { verdict: FORCE_VERDICT, reason: "архив (поиск anekdot.ru)" };
  }
  added++;
}

writeFileSync(poolPath, JSON.stringify(pool, null, 1) + "\n", "utf8");
if (FORCE_VERDICT) writeFileSync(filterPath, JSON.stringify(filter, null, 1) + "\n", "utf8");

console.log(
  `[ok] ${FILE}: +${added} (dup id ${dupId}, dup text ${dupText}, not gay ${notGay}, political ${political}, garbage ${garbage}) | pool ${pool.length}`
);
