// Collect the adult-humour archives from anekdot.ru topic pages.
//
// The site's topic archive is paginated as /tags/<word>/<N>/ and each page
// returns ~50 entries. The generic crawl (collect.mjs) walks the "best of past
// years" calendar, which is where the 8674-joke archive came from, but that
// calendar only surfaces a few gay jokes. The topic pages expose the whole
// selection, several hundred rows, so they are the volume source.
//
// Records are merged into data/gay-extra.json and later folded into the main
// pool. Verdicts are left empty: scripts/classify-pool.mjs must read them.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const OUT = "C:/Users/staro/.config/opencode/biz/meme-bot/data/gay-extra.json";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";

// anekdot.ru topic links use cp1251 percent-encoding
function cp1251(s) {
  const bytes = [];
  for (const ch of s) {
    const code = ch.codePointAt(0);
    if (code < 128) bytes.push(code);
    else if (code >= 0x410 && code <= 0x44f) bytes.push(code - 0x410 + 0xc0);
    else if (ch === "ё") bytes.push(0xb8);
    else if (ch === "Ё") bytes.push(0xa8);
    else bytes.push(0x3f);
  }
  return bytes.map((b) => "%" + b.toString(16).toUpperCase().padStart(2, "0")).join("");
}

function decode(s) {
  const map = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&nbsp;": " ", "&laquo;": "«", "&raquo;": "»", "&mdash;": "—", "&ndash;": "–", "&hellip;": "…" };
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&[a-z]+;/gi, (m) => map[m.toLowerCase()] ?? m);
}

function stripHtml(s) {
  return decode(s.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, " "))
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Each joke block is a <div class="topicbox"> with the text in <div class="text">
// and the rating in a voteresult element, plus a /id/<n>/ link.
function parsePage(html) {
  const out = [];
  const parts = html.split('<div class="topicbox"');
  for (const part of parts.slice(1)) {
    const idM = part.match(/\/id\/(\d+)\//);
    if (!idM) continue;
    const id = idM[1];
    let text = "";
    const tM = part.match(/<div class="text">([\s\S]*?)<\/div>/);
    if (tM) text = stripHtml(tM[1]);
    if (!text) {
      const alt = part.match(/<div class="text" itemprop="text">([\s\S]*?)<\/div>/);
      if (alt) text = stripHtml(alt[1]);
    }
    // The rating lives in <div class="votingbox"><div class="num">N</div>.
    const plusM = part.match(/<div class="votingbox"><div class="num">([+\-−]?\d+)/) || part.match(/<div class="num">([+\-−]?\d+)/);
    const plus = plusM ? Number(plusM[1].replace("−", "-")) : 0;
    if (text.length < 20) continue;
    out.push({ id, text, plus, source: "tag" });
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

const TAGS = ["геи", "секс", "пошлые", "любовь", "мужчины"];
for (const tag of TAGS) {
  const base = `https://www.anekdot.ru/tags/${cp1251(tag)}`;
  let firstPageIds = null;
  for (let page = 1; page <= 40; page++) {
    const url = page === 1 ? `${base}/` : `${base}/${page}/`;
    let html;
    try {
      html = await fetchPage(url);
    } catch (e) {
      console.log(`[warn] ${tag} p${page}: ${e.message}`);
      break;
    }
    const rows = parsePage(html);
    if (rows.length === 0) {
      console.log(`[${tag}] page ${page}: empty, archive ended`);
      break;
    }
    const ids = rows.map((j) => String(j.id)).sort().join(",");
    if (page === 1) firstPageIds = ids;
    // Pagination wraps back to page 1 past the last page, so an identical page
    // is the real end signal — not "no fresh rows" (page 1 is always fresh-less
    // on a re-run).
    if (page > 1 && ids === firstPageIds) {
      console.log(`[${tag}] page ${page} repeats page 1, archive ended`);
      break;
    }
    let fresh = 0;
    for (const j of rows) {
      if (byId.has(String(j.id))) continue;
      byId.set(String(j.id), j);
      fresh++;
    }
    console.log(`[${tag}] page ${page}: ${rows.length} rows, +${fresh} (total ${byId.size})`);
    writeFileSync(OUT, JSON.stringify([...byId.values()], null, 1) + "\n", "utf8");
    await new Promise((r) => setTimeout(r, 400));
  }
}

console.log(`[ok] collected ${byId.size} jokes into ${OUT}`);
