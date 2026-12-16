// Drop generated jokes that read as garbage.
//
// The generator produces ~7 good jokes out of 10. The rest are: latin-letter
// transliterations ("два gays"), wrong words that happen to look similar
// ("Гой" — a gentile, not a gay man), chopped sentences from an upstream parse,
// or a setup without a punchline. Posting those costs subscribers, so they are
// removed BEFORE the pool, and the verdict is set to "bad_generated" so the
// joke never comes back.
//
// Usage: node scripts/clean-generated.mjs [--dry]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const POOL = join(ROOT, "data", "pool.json");
const FILTER = join(ROOT, "data", "pool-filter.json");
const DRY = process.argv.includes("--dry");

const pool = JSON.parse(readFileSync(POOL, "utf8").replace(/^\uFEFF/, ""));
const filter = existsSync(FILTER) ? JSON.parse(readFileSync(FILTER, "utf8").replace(/^\uFEFF/, "")) : {};

// Latin inside a Russian joke is almost always a transliteration bug ("gays",
// "gay-club") or a leaked URL, not a deliberate word.
const LATIN_WORD = /(?<![а-яё])[a-z]{2,}(?![а-яё])/i;
// "Гой" is a gentile in Jewish context; the model used it as a synonym for a
// gay man. Same class of error: "Геи" misspelled as "Гои", "Гей" as "Гой".
const WRONG_WORDS = /(?<![а-яё])гой(?![а-яё])|(?<![а-яё])гои(?![а-яё])|гей-гей|педераст\w*\./i;
// A model sometimes emits its own instruction or a meta note.
const META = /вот (?:несколько|шутк)|надеюсь, (?:вам|тебе) понрав|придумай|шутка \d/i;

function badReason(text) {
  const t = text.trim();
  if (t.length < 40) return "слишком короткая";
  if (t.length > 700) return "слишком длинная";
  if (LATIN_WORD.test(t)) return "латиница в русской шутке";
  if (WRONG_WORDS.test(t)) return "неверное слово (гой/гои)";
  if (META.test(t)) return "текст модели, не шутка";
  // A joke needs a turn. Two sentences with no dash, colon or question are
  // usually a disconnected fragment.
  if (!/[—–\-:?]/.test(t)) return "нет диалога и развязки";
  // Repeated word pairs look like a stutter from a truncated generation.
  if (/\b(\S+)\s+\1\b/i.test(t)) return "повтор слова";
  // Unbalanced quotes are a sign of a cut-off quote.
  if ((t.match(/"/g) || []).length % 2 === 1) return "непарная кавычка";
  return null;
}

let dropped = 0;
const reasons = {};
const kept = [];
for (const j of pool) {
  // Only generated entries are checked: the archive has been curated already.
  if (!String(j.id).startsWith("gen-")) {
    kept.push(j);
    continue;
  }
  const reason = badReason(j.text);
  if (!reason) {
    kept.push(j);
    continue;
  }
  dropped++;
  reasons[reason] = (reasons[reason] || 0) + 1;
  filter[String(j.id)] = { verdict: "bad_generated", reason };
}

console.log(`[${DRY ? "dry" : "ok"}] dropped ${dropped} generated jokes, kept ${kept.length}`);
console.log(JSON.stringify(reasons, null, 2));

if (!DRY && dropped > 0) {
  writeFileSync(POOL, JSON.stringify(kept, null, 1) + "\n", "utf8");
  writeFileSync(FILTER, JSON.stringify(filter, null, 1) + "\n", "utf8");
}
