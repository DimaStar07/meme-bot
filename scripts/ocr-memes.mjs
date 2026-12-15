// OCR every meme in data/memes/pool.json that has no text yet.
//
// Runs in GitHub Actions (ubuntu-latest has tesseract with the rus language
// pack; the Windows box has Windows.Media.Ocr, which is slower to batch).
// Downloads the picture, reads the caption baked into it, stores the result.
//
// A meme without any recognised text is a purely visual joke: it gets
// `text: ""` and is left for scripts/classify-memes.mjs to decide by votes.
//
// Usage: node scripts/ocr-memes.mjs [--limit=80]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const POOL = join(ROOT, "data", "memes", "pool.json");
const TMP = join(ROOT, "data", "memes", "tmp");

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);
const LIMIT = Number(args.limit || 80);

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const pool = JSON.parse(readFileSync(POOL, "utf8").replace(/^\uFEFF/, ""));
const todo = pool.filter((m) => !m.ocr_done).slice(0, LIMIT);
if (todo.length === 0) {
  console.log("[skip] nothing to OCR");
  process.exit(0);
}

mkdirSync(TMP, { recursive: true });
let done = 0;
let withText = 0;

for (const m of todo) {
  const ext = (m.img.match(/\.(jpe?g|png|gif)$/i) || [])[1] || "jpg";
  const file = join(TMP, `${m.id}.${ext}`);
  // Pictures collected by collect-bing.mjs / collect-joy.mjs are already in the
  // repo, so no download is needed (and their hosts block the runner anyway).
  const local = !/^https?:/i.test(m.img) ? join(ROOT, m.img) : null;
  // A referer only helps anekdot.ru. Sending it to VK's CDN is what made every
  // VK picture fail to download, so match the referer to the host.
  const referer = /vkuserphoto|userapi|vk\.com/.test(m.img) ? "https://vk.com/" : "https://www.anekdot.ru/";
  try {
    if (!local && !existsSync(file)) {
      const res = await fetch(m.img, { headers: { "user-agent": UA, referer } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    }
    const src = local || file;
    // Upscaling tiny pictures raises OCR accuracy a lot; tesseract likes ~300 dpi.
    const text = execFileSync(
      "tesseract",
      [src, "-", "-l", "rus", "--psm", "6"],
      { encoding: "utf8", maxBuffer: 4 * 1024 * 1024, timeout: 60000 }
    )
      .replace(/\r/g, "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .join("\n")
      .trim();
    m.text = text.slice(0, 1200);
    m.ocr_done = true;
    if (m.text.length >= 8) withText++;
    done++;
  } catch (err) {
    m.ocr_done = true;
    m.text = "";
    m.ocr_error = String(err.message || err).slice(0, 120);
    done++;
  }
  if (done % 10 === 0) {
    writeFileSync(POOL, JSON.stringify(pool, null, 1) + "\n", "utf8");
    console.log(`[progress] ${done}/${todo.length}, text found in ${withText}`);
  }
}

writeFileSync(POOL, JSON.stringify(pool, null, 1) + "\n", "utf8");
console.log(`[ok] OCR ${done} memes, text found in ${withText}`);
