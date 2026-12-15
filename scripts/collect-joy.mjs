// Collect gay-themed pictures from joyreactor.cc tag pages.
//
// The tag pages are server-rendered with the post pictures in <link rel=preload>
// and <img> tags, which is enough for a crawler. Tags are paginated as /tag/<w>/<N>
// and every page carries ~10-15 pictures. Photos are downloaded once and stored
// under data/memes/img/ keyed by content hash, same as collect-bing.mjs.
//
// Usage: node scripts/collect-joy.mjs [--pages=15]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const POOL = join(ROOT, "data", "memes", "pool.json");
const IMGDIR = join(ROOT, "data", "memes", "img");
mkdirSync(IMGDIR, { recursive: true });

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const TAGS = ["геи", "гей", "gay", "гей-клуб", "лгбт", "пидор", "гомосек"];
const PAGES = Number((process.argv.find((a) => a.startsWith("--pages=")) || "--pages=15").split("=")[1]);

function extOf(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) return "jpg";
  if (buf[0] === 0x89 && buf[1] === 0x50) return "png";
  if (buf.slice(0, 4).toString() === "RIFF" && buf.slice(8, 12).toString() === "WEBP") return "webp";
  if (buf[0] === 0x47 && buf[1] === 0x49) return "gif";
  return "";
}

async function download(url) {
  const host = new URL(url).hostname;
  const r = await fetch(url, {
    headers: { "user-agent": UA, referer: `https://${host.replace(/^img\d*\./, "")}/` },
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

let added = 0;
for (const tag of TAGS) {
  let kept = 0;
  for (let p = 1; p <= PAGES; p++) {
    const url = p === 1 ? `https://joyreactor.cc/tag/${encodeURIComponent(tag)}` : `https://joyreactor.cc/tag/${encodeURIComponent(tag)}/${p}`;
    let html;
    try {
      const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      html = await r.text();
    } catch (e) {
      console.log(`[warn] ${tag} p${p}: ${e.message}`);
      break;
    }
    const urls = [...new Set([...html.matchAll(/https:\/\/img\d*\.(?:joyreactor\.cc|reactor\.cc)\/pics\/post\/[^"'\s]+?\.(?:jpe?g|png|webp|gif)/g)].map((m) => m[0]))];
    if (!urls.length) {
      console.log(`[${tag}] page ${p}: no pictures, done`);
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
      const id = `joy-${hash}`;
      if (byId.has(id)) continue;
      writeFileSync(`${IMGDIR}/${hash}.${got.ext}`, got.buf);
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
        source: `joy:${tag}`,
      });
      added++;
      kept++;
      await new Promise((r) => setTimeout(r, 100));
    }
    console.log(`[${tag}] page ${p}: ${urls.length} pics, +${kept} total`);
    writeFileSync(POOL, JSON.stringify([...byId.values()], null, 1) + "\n", "utf8");
    await new Promise((r) => setTimeout(r, 400));
  }
}

console.log(`[ok] pool ${byId.size} (+${added})`);
