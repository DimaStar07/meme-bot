// Collect gay-themed picture memes from Bing Images.
//
// VK's gay publics are blocked for Russia, reddit answers 403, and anekdot.ru
// has only a handful of pictures. Bing Images still serves plain results to a
// desktop UA, and its `murl` field is the direct image URL, so a set of
// theme-specific queries yields a few hundred pictures.
//
// Every image is downloaded, hashed by content, and stored under
// data/memes/img/<hash>.<ext>. The record keeps `img` as the local file path so
// the poster never depends on a hotlink. `verdict` stays "unknown" until
// scripts/classify-memes.mjs reads the OCR text.
//
// Usage: node scripts/collect-bing.mjs [--pages=3]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const POOL = join(ROOT, "data", "memes", "pool.json");
const IMGDIR = join(ROOT, "data", "memes", "img");
mkdirSync(IMGDIR, { recursive: true });

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const QUERIES = [
  "гей мем",
  "гей мемы смешные",
  "гей юмор картинки",
  "пошлые гей мемы",
  "пидор мем",
  "гей анекдот картинка",
  "гей клуб мем",
  "голубой юмор мем",
  "лгбт мем смешной",
  "гей шутки картинки",
];

function unescapeHtml(s) {
  return s.replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

async function bingPage(query, first) {
  const url = `https://www.bing.com/images/search?q=${encodeURIComponent(query)}&first=${first}&form=HDRSC2`;
  const r = await fetch(url, { headers: { "user-agent": UA, "accept-language": "ru,en;q=0.8" }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const html = await r.text();
  const urls = [];
  for (const m of html.matchAll(/murl&quot;:&quot;(https?:[^&]+?)&quot;/g)) urls.push(unescapeHtml(m[1]));
  for (const m of html.matchAll(/"murl":"(https?:[^"]+?)"/g)) urls.push(unescapeHtml(m[1]));
  return [...new Set(urls)];
}

function extOf(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) return "jpg";
  if (buf[0] === 0x89 && buf[1] === 0x50) return "png";
  if (buf.slice(0, 4).toString() === "RIFF" && buf.slice(8, 12).toString() === "WEBP") return "webp";
  if (buf[0] === 0x47 && buf[1] === 0x49) return "gif";
  return "";
}

async function download(url) {
  const r = await fetch(url, {
    headers: { "user-agent": UA, referer: "https://www.bing.com/", "accept-language": "ru,en;q=0.8" },
    signal: AbortSignal.timeout(25000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 8000 || buf.length > 8_000_000) throw new Error("size");
  const ext = extOf(buf);
  if (!ext) throw new Error("not an image");
  return { buf, ext };
}

const pool = existsSync(POOL) ? JSON.parse(readFileSync(POOL, "utf8").replace(/^\uFEFF/, "")) : [];
const byId = new Map(pool.map((m) => [String(m.id), m]));
// Content hash dedupe: the same meme is reposted across many sites.
for (const m of pool) {
  if (m.img && /\/img\//.test(m.img) && m.hash) byId.set(m.id, m);
}

let added = 0;
const PAGES = Number((process.argv.find((a) => a.startsWith("--pages=")) || "--pages=3").split("=")[1]);

for (const q of QUERIES) {
  let kept = 0;
  for (let p = 0; p < PAGES; p++) {
    let urls;
    try {
      urls = await bingPage(q, p * 35 + 1);
    } catch (e) {
      console.log(`[warn] ${q} page ${p + 1}: ${e.message}`);
      break;
    }
    for (const u of urls) {
      let got;
      try {
        got = await download(u);
      } catch {
        continue;
      }
      const hash = createHash("sha1").update(got.buf).digest("hex").slice(0, 16);
      const id = `bing-${hash}`;
      if (byId.has(id)) continue;
      const file = `${IMGDIR}/${hash}.${got.ext}`;
      writeFileSync(file, got.buf);
      byId.set(id, {
        id,
        img: `data/memes/img/${hash}.${got.ext}`,
        hash,
        votes: 0,
        w: 0,
        h: 0,
        text: "",
        trusted: false,
        verdict: "unknown",
        source: `bing:${q}`,
      });
      added++;
      kept++;
      await new Promise((r) => setTimeout(r, 120));
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  console.log(`[${q}] +${kept}`);
  writeFileSync(POOL, JSON.stringify([...byId.values()], null, 1) + "\n", "utf8");
}

console.log(`[ok] pool ${byId.size} (+${added})`);
