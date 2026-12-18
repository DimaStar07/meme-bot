// Rank the postable jokes by how good they are, not by the archive's raw rating.
//
// Generated jokes all got the median rating from merge-generated.mjs, so the
// feed mixes archive and generated material evenly. For the *site* and for the
// best-of picks, however, quality matters: a joke with a real punchline, two
// speakers and no filler breaks is better than a one-liner that only mentions
// the topic.
//
// This writes data/best-jokes.json — the top N by that score — which
// build-site.mjs uses for the landing page.
//
// Usage: node scripts/rank-jokes.mjs [--limit=300]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isGayJoke, isPolitical } from "./bot.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);
const LIMIT = Number(args.limit || 300);

const pool = JSON.parse(readFileSync(join(ROOT, "data", "pool.json"), "utf8").replace(/^\uFEFF/, ""));
const filter = JSON.parse(readFileSync(join(ROOT, "data", "pool-filter.json"), "utf8").replace(/^\uFEFF/, ""));
const tonePath = join(ROOT, "data", "tone.json");
const tone = existsSync(tonePath) ? JSON.parse(readFileSync(tonePath, "utf8").replace(/^\uFEFF/, "")) : {};

function score(j) {
  const text = j.text;
  let s = 0;

  // A dialogue is the classic joke shape; a bare statement is weaker.
  if (/[—–-]\s/.test(text)) s += 3;
  if ((text.match(/[—–-]\s/g) || []).length >= 3) s += 2;
  if (/^[—–-]/.test(text.trim())) s += 1;

  // A punchline has a turn. Colon-then-reveal and the last line being short are
  // weak signals, but they separate "сценка" from "просто фраза".
  const lines = text.split("\n").filter(Boolean);
  if (lines.length >= 3) s += 2;
  if (lines.length >= 4) s += 1;
  const last = lines[lines.length - 1] || "";
  if (last.length > 0 && last.length <= 60) s += 1;

  // Length sweet spot: too short = no setup, too long = a story, not a joke.
  const len = text.length;
  if (len >= 80 && len <= 400) s += 3;
  else if (len > 400 && len <= 700) s += 1;
  else if (len < 60) s -= 2;

  // Archive rating is a real human signal, but it dwarfs everything else, so it
  // is capped.
  s += Math.min(4, Math.max(0, Math.log10(Math.max(1, j.plus || 1)) * 1.2));

  // Negatives that usually make a joke unusable in a feed.
  if (/^\s*[A-ZА-ЯЁ ]{12,}$/.test(text)) s -= 3; // a shouted caption, not a joke
  if (/http|t\.me|подпис|реклам|заказ/i.test(text)) s -= 5;
  if (text.length > 900) s -= 4;
  return s;
}

// Same joke arrives from several archives with different dashes, quotes and
// spacing ("гей-парад" vs "гей—парад"). Without dedup the top of the site is
// the same punchline three times, which reads as a broken archive.
function normKey(text) {
  return String(text)
    .toLowerCase()
    .replace(/[—–−]/g, "-")
    .replace(/[«»""„]/g, '"')
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .slice(0, 220);
}

const seen = new Set();
const jokes = pool
  .filter((j) => (filter[String(j.id)] || {}).verdict === "ok")
  // Generated jokes read like slop next to real archive material, so the site
  // and the feed use only the archive. No new generations are ranked.
  .filter((j) => !/^gen-/.test(String(j.id)))
  // Tone: the channel laughs with gays, not at them. "anti" jokes are out.
  .filter((j) => (tone[String(j.id)] || {}).tone !== "anti")
  .filter((j) => isGayJoke(j.text) && !isPolitical(j.text))
  .map((j) => ({ id: String(j.id), text: j.text, plus: j.plus || 0, score: score(j) }))
  .sort((a, b) => b.score - a.score)
  .filter((j) => {
    const k = normKey(j.text);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  })
  .slice(0, LIMIT);

writeFileSync(join(ROOT, "data", "best-jokes.json"), JSON.stringify(jokes, null, 1) + "\n", "utf8");
console.log(`[ok] ranked ${jokes.length} jokes, score ${jokes[0]?.score.toFixed(1)}..${jokes[jokes.length - 1]?.score.toFixed(1)}`);
console.log("--- top 3 ---");
for (const j of jokes.slice(0, 3)) console.log(`[${j.score.toFixed(1)}] ${j.text.slice(0, 120).replace(/\n/g, " / ")}`);
