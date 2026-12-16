// Fold data/generated.json into data/pool.json and make the new jokes postable.
//
// Generated jokes carry plus=0 while the archive is sorted by rating, so they
// would sit at the very bottom forever. They get the median rating of the
// archive instead: high enough to reach the feed in a few days, low enough not
// to push out the hand-picked anekdot.ru material.
//
// Verdicts are written as "ok" — gen-jokes.mjs only produces on-theme jokes and
// already filtered duplicates, so a second model pass would only cost tokens.
//
// Usage: node scripts/merge-generated.mjs
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isGayJoke, isPolitical, normalizeKey } from "./bot.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const POOL = join(ROOT, "data", "pool.json");
const GEN = join(ROOT, "data", "generated.json");
const FILTER = join(ROOT, "data", "pool-filter.json");

if (!existsSync(GEN)) {
  console.log("[info] no data/generated.json, nothing to merge");
  process.exit(0);
}

const pool = JSON.parse(readFileSync(POOL, "utf8").replace(/^\uFEFF/, ""));
const gen = JSON.parse(readFileSync(GEN, "utf8").replace(/^\uFEFF/, ""));
const filter = existsSync(FILTER) ? JSON.parse(readFileSync(FILTER, "utf8").replace(/^\uFEFF/, "")) : {};

// Median of the positive ratings: the middle of the quality range.
const ratings = pool.map((j) => j.plus || 0).filter((p) => p > 0).sort((a, b) => a - b);
const median = ratings[Math.floor(ratings.length / 2)] || 0;

const have = new Set(pool.map((j) => String(j.id)));
// Duplicates by text matter as much as by id: the generator can rephrase a
// joke it already produced in an earlier run, and the same joke under two ids
// would be posted twice in the feed.
const seenText = new Set(pool.map((j) => normalizeKey(j.text)));
let added = 0;
let dupText = 0;
for (const j of gen) {
  const id = String(j.id);
  if (have.has(id)) continue;
  if (!isGayJoke(j.text) || isPolitical(j.text)) continue;
  const key = normalizeKey(j.text);
  if (seenText.has(key)) {
    dupText++;
    continue;
  }
  seenText.add(key);
  have.add(id);
  const entry = { ...j, id, plus: median };
  pool.push(entry);
  filter[id] = { verdict: "ok", reason: "сгенерирована по теме канала" };
  added++;
}

if (added > 0) {
  pool.sort((a, b) => (b.plus || 0) - (a.plus || 0));
  writeFileSync(POOL, JSON.stringify(pool, null, 1) + "\n", "utf8");
  writeFileSync(FILTER, JSON.stringify(filter, null, 1) + "\n", "utf8");
}

const postable = pool.filter(
  (j) => (filter[String(j.id)] || {}).verdict === "ok" && isGayJoke(j.text || "") && !isPolitical(j.text || "")
).length;
console.log(`[ok] merged ${added} generated jokes (${dupText} text duplicates skipped) | pool ${pool.length} | postable ${postable}`);
