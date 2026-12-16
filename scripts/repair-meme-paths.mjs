// Repair meme records whose file was renamed by resize-memes.ps1.
//
// The resizer writes every picture as <basename>.jpg, so a record that pointed
// at <basename>.png now points at nothing and sendPhoto would fail. This
// rewrites img to the .jpg when it exists, and drops the record from "ok" when
// neither file is there (a deleted download must not stall the feed).
//
// Usage: node scripts/repair-meme-paths.mjs [--dry]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const POOL = join(ROOT, "data", "memes", "pool.json");
const DRY = process.argv.includes("--dry");

const pool = JSON.parse(readFileSync(POOL, "utf8").replace(/^\uFEFF/, ""));
let fixed = 0;
let demoted = 0;

for (const m of pool) {
  if (!m.img) continue;
  // Remote pictures (anekdot.ru, VK) are downloaded at send time by
  // photoForm(); only local files under data/memes/img can be missing.
  if (/^https?:/i.test(m.img)) continue;
  const abs = join(ROOT, m.img);
  if (existsSync(abs)) continue;
  const jpg = m.img.replace(/\.(png|webp|gif)$/i, ".jpg");
  if (jpg !== m.img && existsSync(join(ROOT, jpg))) {
    m.img = jpg;
    fixed++;
    continue;
  }
  // The picture is gone: keep the record for history but make it unpostable.
  if (m.verdict === "ok") {
    m.verdict = "missing_file";
    demoted++;
  }
}

console.log(`[${DRY ? "dry" : "ok"}] renamed ${fixed} paths, demoted ${demoted} missing pictures`);

if (!DRY && (fixed || demoted)) {
  writeFileSync(POOL, JSON.stringify(pool, null, 1) + "\n", "utf8");
}
