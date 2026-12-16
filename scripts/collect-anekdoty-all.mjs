// Collect every category of anekdoty.ru, not just the adult ones.
//
// The site has 141 themed categories (/<slug>/, 20 jokes per page, slug pages
// up to ~24). Picking only the obviously adult ones misses jokes that mention
// the topic inside an unrelated category, so this walks all of them and lets
// the gay filter do the selecting later.
//
// Output: data/extra2-all.json [{ id: "anr-<id>", text, plus, url, source }]
//
// Usage: node scripts/collect-anekdoty-all.mjs
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "data", "extra2-all.json");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";

function decode(s) {
  const map = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&nbsp;": " ", "&laquo;": "«", "&raquo;": "»", "&mdash;": "—", "&ndash;": "–", "&hellip;": "…" };
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&[a-z]+;/gi, (m) => map[m.toLowerCase()] ?? m);
}

function stripHtml(s) {
  return decode(s.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, ""))
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parsePage(html) {
  const out = [];
  for (const part of html.split(/<li id="/).slice(1)) {
    const idM = /^(\d+)/.exec(part);
    if (!idM) continue;
    const pM = part.match(/<p>([\s\S]*?)<\/p>/);
    if (!pM) continue;
    const text = stripHtml(pM[1]);
    if (text.length < 25) continue;
    const likeM = part.match(/class="like-counter">(-?\d+)</);
    out.push({ id: `anr-${idM[1]}`, text, plus: likeM ? Number(likeM[1]) : 0, url: "", source: "anekdoty" });
  }
  return out;
}

async function fetchPage(url) {
  const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return await r.text();
}

const byId = new Map();
if (existsSync(OUT)) {
  const prev = JSON.parse(readFileSync(OUT, "utf8").replace(/^\uFEFF/, ""));
  for (const j of prev) byId.set(String(j.id), j);
}

// The category list comes from the site index, so a new category is picked up
// without a code change.
let slugs = [];
try {
  const home = await fetchPage("https://anekdoty.ru/");
  slugs = [...new Set([...home.matchAll(/href="https:\/\/anekdoty\.ru\/([a-z0-9-]+)\/"/g)].map((m) => m[1]))]
    .filter((s) => s !== "p" && s !== "stihi");
} catch (e) {
  console.log(`[warn] index: ${e.message}`);
}
console.log(`categories: ${slugs.length}`);

for (const slug of slugs) {
  let added = 0;
  for (let page = 1; page <= 30; page++) {
    const url = page === 1 ? `https://anekdoty.ru/${slug}/` : `https://anekdoty.ru/${slug}/${page}/`;
    let html;
    try {
      html = await fetchPage(url);
    } catch (e) {
      if (page > 1) break; // 404 past the last page is the normal end
      console.log(`[skip] ${slug}: ${e.message}`);
      break;
    }
    const rows = parsePage(html);
    if (!rows.length) break;
    let fresh = 0;
    for (const j of rows) {
      if (byId.has(j.id)) continue;
      byId.set(j.id, j);
      fresh++;
    }
    added += fresh;
    if (!fresh) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  console.log(`[${slug}] +${added} (total ${byId.size})`);
  writeFileSync(OUT, JSON.stringify([...byId.values()], null, 1) + "\n", "utf8");
}

console.log(`[ok] collected ${byId.size} jokes into ${OUT}`);
