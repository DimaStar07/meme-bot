// Expand data/pool.json with jokes from the full scrape (data/all-scraped.json).
//
// The original pool was cut at plus >= 1361 (top ~11% of the scrape, 998 jokes).
// At 48 posts a day that is ~16 days of content, so the pool has to grow.
// This script merges everything above MIN_PLUS into pool.json, deduplicating by
// normalized text, and keeps the file sorted by rating (the best go out first).
//
// New entries are NOT postable until scripts/classify-pool.mjs has given them a
// verdict: loadPool() only accepts an explicit "ok".
//
// Run: node scripts/expand-pool.mjs [--min-plus=600]
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanJokeText } from "./joke-text.mjs";
import { isPolitical, normalizeKey } from "./bot.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);
const MIN_PLUS = Number(args["min-plus"] || 600);

const all = JSON.parse(readFileSync(join(ROOT, "data", "all-scraped.json"), "utf8").replace(/^\uFEFF/, ""));
const poolPath = join(ROOT, "data", "pool.json");
const pool = JSON.parse(readFileSync(poolPath, "utf8").replace(/^\uFEFF/, ""));

const seen = new Set(pool.map((j) => normalizeKey(j.text)));
const out = [...pool];
let added = 0;
let dropped = 0;

for (const j of all) {
  const plus = Number(j.plus) || 0;
  if (plus < MIN_PLUS) continue;
  const text = cleanJokeText(j.text);
  if (text.length < 40 || text.length > 1200) continue;
  if (!/[а-яё]/i.test(text)) continue;
  if (isPolitical(text)) continue;
  const key = normalizeKey(text);
  if (seen.has(key)) continue;
  seen.add(key);
  out.push({
    id: String(j.id),
    text,
    plus,
    date: j.date || null,
    url: j.url || `https://www.anekdot.ru/id/${j.id}/`,
  });
  added++;
}

out.sort((a, b) => b.plus - a.plus);
writeFileSync(poolPath, JSON.stringify(out, null, 1) + "\n", "utf8");
console.log(
  `[ok] pool.json: ${pool.length} -> ${out.length} jokes (+${added}, min plus ${MIN_PLUS}, range ${out[0]?.plus}..${out[out.length - 1]?.plus})`
);
