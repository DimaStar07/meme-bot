// Collect the adult ("интим") archive from anekdotov.net.
//
// The site is windows-1251 and uses unquoted attributes, so the generic
// anekdot.ru parser does not apply. Each joke is <div class=anekdot><p>…
// and the section is paginated as /intim/index-page-N.html (~35 pages).
// There are also sub-tags (/intim/seks/, /intim/chlen/, /intim/paren/), which
// are just filtered views of the same archive.
//
// Output: data/extra3.json [{ id: "anv-<hash>", text, plus, url, source }]
//
// Usage: node scripts/collect-anekdotov.mjs
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "data", "extra3.json");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";

const CP1251 = [
  0x0402, 0x0403, 0x201a, 0x0453, 0x201e, 0x2026, 0x2020, 0x2021, 0x20ac, 0x2030, 0x0409, 0x2039, 0x040a, 0x040c, 0x040b, 0x040f,
  0x0452, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x0098, 0x2122, 0x0459, 0x203a, 0x045a, 0x045c, 0x045b, 0x045f,
  0x00a0, 0x040e, 0x045e, 0x0408, 0x00a4, 0x0490, 0x00a6, 0x00a7, 0x0401, 0x00a9, 0x0404, 0x00ab, 0x00ac, 0x00ad, 0x00ae, 0x0407,
  0x00b0, 0x00b1, 0x0406, 0x0456, 0x0491, 0x00b5, 0x00b6, 0x00b7, 0x0451, 0x2116, 0x0454, 0x00bb, 0x0458, 0x0405, 0x0455, 0x0457,
  0x0410, 0x0411, 0x0412, 0x0413, 0x0414, 0x0415, 0x0416, 0x0417, 0x0418, 0x0419, 0x041a, 0x041b, 0x041c, 0x041d, 0x041e, 0x041f,
  0x0420, 0x0421, 0x0422, 0x0423, 0x0424, 0x0425, 0x0426, 0x0427, 0x0428, 0x0429, 0x042a, 0x042b, 0x042c, 0x042d, 0x042e, 0x042f,
  0x0430, 0x0431, 0x0432, 0x0433, 0x0434, 0x0435, 0x0436, 0x0437, 0x0438, 0x0439, 0x043a, 0x043b, 0x043c, 0x043d, 0x043e, 0x043f,
  0x0440, 0x0441, 0x0442, 0x0443, 0x0444, 0x0445, 0x0446, 0x0447, 0x0448, 0x0449, 0x044a, 0x044b, 0x044c, 0x044d, 0x044e, 0x044f,
];

function decodeCp1251(buf) {
  const b = Buffer.from(buf);
  let out = "";
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    out += c < 0x80 ? String.fromCharCode(c) : String.fromCharCode(CP1251[c - 0x80] ?? 0x3f);
  }
  return out;
}

function decodeEntities(s) {
  const map = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&nbsp;": " ", "&laquo;": "«", "&raquo;": "»", "&mdash;": "—", "&hellip;": "…" };
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&[a-z]+;/gi, (m) => map[m.toLowerCase()] ?? m);
}

function stripHtml(s) {
  return decodeEntities(s.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, ""))
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// <div class=anekdot><p> text </div><table class=nizposta ...>
// The rating sits in the following table, but the value is the site's own
// aggregate; we keep 0 and let the anekdot.ru ratings do the ordering.
function parsePage(html) {
  const out = [];
  for (const part of html.split(/<div class=anekdot>/i).slice(1)) {
    const end = part.search(/<\/div>/i);
    if (end < 0) continue;
    const text = stripHtml(part.slice(0, end));
    if (text.length < 25) continue;
    const anchor = (part.match(/<a href=(\/anekdot\/[^ >]+)/) || [])[1] || "";
    const id = `anv-${createHash("sha1").update(text).digest("hex").slice(0, 12)}`;
    out.push({ id, text, plus: 0, url: anchor ? `https://anekdotov.net${anchor}` : "", source: "anekdotov" });
  }
  return out;
}

const byId = new Map();
if (existsSync(OUT)) {
  const prev = JSON.parse(readFileSync(OUT, "utf8").replace(/^\uFEFF/, ""));
  for (const j of prev) byId.set(String(j.id), j);
}

const SECTIONS = ["intim"];
for (const sec of SECTIONS) {
  for (let page = 1; page <= 45; page++) {
    const url = page === 1 ? `https://anekdotov.net/${sec}/` : `https://anekdotov.net/${sec}/index-page-${page}.html`;
    let html;
    try {
      const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      html = decodeCp1251(await r.arrayBuffer());
    } catch (e) {
      console.log(`[warn] ${sec} p${page}: ${e.message}`);
      break;
    }
    const rows = parsePage(html);
    if (!rows.length) {
      console.log(`[${sec}] page ${page}: empty, done`);
      break;
    }
    let fresh = 0;
    for (const j of rows) {
      if (byId.has(j.id)) continue;
      byId.set(j.id, j);
      fresh++;
    }
    console.log(`[${sec}] page ${page}: ${rows.length} rows, +${fresh} (total ${byId.size})`);
    writeFileSync(OUT, JSON.stringify([...byId.values()], null, 1) + "\n", "utf8");
    if (fresh === 0) break;
    await new Promise((r) => setTimeout(r, 300));
  }
}

console.log(`[ok] collected ${byId.size} jokes into ${OUT}`);
