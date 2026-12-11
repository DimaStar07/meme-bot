// Build data/pool.json from data/jokes.json: cleaned text, sorted by rating,
// duplicates removed. Run: node scripts/build-pool.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanJokeText } from "./joke-text.mjs";
import { isPolitical, normalizeKey } from "./bot.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = JSON.parse(readFileSync(join(ROOT, "data", "jokes.json"), "utf8"));

const seen = new Set();
const out = [];
for (const j of src) {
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
    plus: Number(j.plus) || 0,
    date: j.date || null,
    url: j.url || `https://www.anekdot.ru/id/${j.id}/`,
  });
}

out.sort((a, b) => b.plus - a.plus);
writeFileSync(join(ROOT, "data", "pool.json"), JSON.stringify(out, null, 1) + "\n", "utf8");
console.log(`pool.json: ${out.length} jokes, plus ${out[0]?.plus}..${out[out.length - 1]?.plus}`);
