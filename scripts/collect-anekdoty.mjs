// Collect jokes from anekdoty.ru category pages.
//
// anekdoty.ru has explicit themed categories (про геев, про секс, пошлые
// анекдоты), paginated as /<category>/<N>/ with 20 jokes per page. Each joke is
// a <li id="12345"> block with the text in a <p> and a rating in a
// .like-counter div. That is a much tighter source than the generic crawl.
//
// Output: data/extra2.json [{ id: "anr-<id>", text, plus, url, source }]
//
// Usage: node scripts/collect-anekdoty.mjs
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "data", "extra2.json");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";

const CATEGORIES = [
  "pro-geev", "pro-seks", "poshlye-anekdoty", "pro-vzroslyh", "cherniy-yumor",
  "pro-lesbiyanok", "pro-lyubov", "pro-parney", "pro-otnoshenija", "samye-smeshnye",
];

function decode(s) {
  const map = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&nbsp;": " ", "&laquo;": "«", "&raquo;": "»", "&mdash;": "—", "&ndash;": "–", "&hellip;": "…" };
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&[a-z]+;/gi, (m) => map[m.toLowerCase()] ?? m);
}

function stripHtml(s) {
  return decode(
    s
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]*>/g, "")
  )
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Each joke: <li id="60627" ...><div class="holder">...<p>TEXT</p>
//   ...<div data-id="60627" ... class="like-counter">197</div>
function parsePage(html) {
  const out = [];
  for (const part of html.split(/<li id="/).slice(1)) {
    const idM = /^(\d+)/.exec(part);
    if (!idM) continue;
    const id = idM[1];
    const pM = part.match(/<p>([\s\S]*?)<\/p>/);
    if (!pM) continue;
    const text = stripHtml(pM[1]);
    if (text.length < 25) continue;
    const likeM = part.match(/class="like-counter">(-?\d+)</);
    const plus = likeM ? Number(likeM[1]) : 0;
    out.push({ id: `anr-${id}`, text, plus, url: "", source: "anekdoty" });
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

for (const cat of CATEGORIES) {
  let added = 0;
  for (let page = 1; page <= 40; page++) {
    const url = page === 1 ? `https://anekdoty.ru/${cat}/` : `https://anekdoty.ru/${cat}/${page}/`;
    let html;
    try {
      html = await fetchPage(url);
    } catch (e) {
      console.log(`[warn] ${cat} p${page}: ${e.message}`);
      break;
    }
    const rows = parsePage(html);
    if (!rows.length) {
      console.log(`[${cat}] page ${page}: empty, done`);
      break;
    }
    let fresh = 0;
    for (const j of rows) {
      if (byId.has(String(j.id))) continue;
      byId.set(String(j.id), j);
      fresh++;
    }
    added += fresh;
    console.log(`[${cat}] page ${page}: ${rows.length} rows, +${fresh} (total ${byId.size})`);
    writeFileSync(OUT, JSON.stringify([...byId.values()], null, 1) + "\n", "utf8");
    await new Promise((r) => setTimeout(r, 300));
  }
  console.log(`[${cat}] +${added} new`);
}

console.log(`[ok] collected ${byId.size} jokes into ${OUT}`);
