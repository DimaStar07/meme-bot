// Collect jokes from vseanekdoty.ru through its WordPress REST API.
//
// The site is a plain WordPress install, so /wp-json/wp/v2/posts supports full
// text search and pagination. One post = one joke, content.rendered is the
// HTML. Search totals on 15.12.2026: "гей" 363, "пидор" 95, "гомосек" 54.
//
// Output: data/extra4.json [{ id: "vsa-<postId>", text, plus, url, source }]
//
// Usage: node scripts/collect-vseanekdoty.mjs
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "data", "extra4.json");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
const QUERIES = [
  "гей", "пидор", "гомосек", "голубой", "лесбиянк", "однопол",
  // The site's search matches full text, so the other spellings and the
  // related vocabulary surface jokes the four main queries miss.
  "пидорас", "пидар", "педрил", "гомик", "гей-парад", "гей-клуб", "лгбт",
  "радуг", "трансвест", "мужелож", "гейство", "нетрадиционн", "заднепривод",
  "гей-свадьб", "гей-движен", "сексуальн меньшинств",
];

function decode(s) {
  const map = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#8212;": "—", "&#8211;": "–", "&#8230;": "…", "&#8216;": "'", "&#8217;": "'", "&#8220;": "«", "&#8221;": "»", "&nbsp;": " " };
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&[a-z#0-9]+;/gi, (m) => map[m.toLowerCase()] ?? m);
}

function stripHtml(s) {
  return decode(
    s
      .replace(/\[indent\]/g, "")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]*>/g, "")
  )
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const byId = new Map();
if (existsSync(OUT)) {
  const prev = JSON.parse(readFileSync(OUT, "utf8").replace(/^\uFEFF/, ""));
  for (const j of prev) byId.set(String(j.id), j);
}

for (const q of QUERIES) {
  let page = 1;
  let added = 0;
  while (page <= 5) {
    const url = `https://vseanekdoty.ru/wp-json/wp/v2/posts?search=${encodeURIComponent(q)}&per_page=100&page=${page}&_fields=id,content,link`;
    let rows;
    try {
      const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      rows = await r.json();
    } catch (e) {
      console.log(`[warn] ${q} p${page}: ${e.message}`);
      break;
    }
    if (!Array.isArray(rows) || !rows.length) break;
    for (const p of rows) {
      const text = stripHtml(p.content?.rendered || "");
      if (text.length < 25) continue;
      const id = `vsa-${p.id}`;
      if (byId.has(id)) continue;
      byId.set(id, { id, text, plus: 0, url: p.link || "", source: "vseanekdoty" });
      added++;
    }
    console.log(`[${q}] page ${page}: ${rows.length} posts, +${added} (total ${byId.size})`);
    writeFileSync(OUT, JSON.stringify([...byId.values()], null, 1) + "\n", "utf8");
    if (rows.length < 100) break;
    page++;
    await new Promise((r) => setTimeout(r, 400));
  }
}

console.log(`[ok] collected ${byId.size} jokes into ${OUT}`);
