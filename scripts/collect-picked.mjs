// Collect gay jokes from two hand-picked pages that Google/DuckDuckGo surface
// for "анекдоты про геев".
//
// Both sites are one long article with the jokes in <p> blocks, so there is no
// pagination to walk: fetch the page, take every paragraph that is long enough
// and mentions the subject, and store it with a content hash as the id.
//
// Output: data/extra6.json  [{ id: "kyv-<sha8>" | "mxm-<sha8>", text, plus, url, source }]
//
// Usage: node scripts/collect-picked.mjs
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "data", "extra6.json");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";

const PAGES = [
  { id: "kyv", url: "https://rest.kyiv.ua/ru/gratters/anekdot-pro-geev-shutki-o-geyah-7183" },
  { id: "mxm", url: "https://www.maximonline.ru/entertainment/luchshie-anekdoty-pro-lgbt-id564122/" },
];

function decode(s) {
  const map = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&nbsp;": " ", "&laquo;": "«", "&raquo;": "»", "&mdash;": "—", "&ndash;": "–", "&hellip;": "…" };
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&[a-z]+;/gi, (m) => map[m.toLowerCase()] ?? m);
}

const GAY = /гей|гея|геев|геям|геями|педик|пидо?р|пидар|гомосек|лесби|однопол|заднеприводн|голуб(?:ые|ых|ым)/i;

function paragraphs(html) {
  // Article markup differs between the two sites but both wrap every joke in
  // <p>. Strip tags, keep the text, drop navigation leftovers.
  return [...html.matchAll(/<p[^>]*>([\s\S]{30,1200}?)<\/p>/g)]
    .map((m) => decode(m[1].replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")))
    .map((t) => t.replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim())
    .filter((t) => t.length >= 30 && t.length <= 1100)
    .filter((t) => GAY.test(t))
    // A paragraph from the site chrome (cookie notice, ad caption) is short and
    // has no dialogue; one or two newlines is the shape of a real joke.
    .filter((t) => !/cookie|подпиш|реклам|©|читайте также|фото:/i.test(t));
}

const byId = new Map();
if (existsSync(OUT)) {
  const prev = JSON.parse(readFileSync(OUT, "utf8").replace(/^\uFEFF/, ""));
  for (const j of prev) byId.set(String(j.id), j);
}

for (const page of PAGES) {
  let html;
  try {
    const res = await fetch(page.url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(40000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    html = await res.text();
  } catch (e) {
    console.log(`[warn] ${page.url}: ${e.message}`);
    continue;
  }
  let added = 0;
  for (const text of paragraphs(html)) {
    const id = `${page.id}-${createHash("sha1").update(text).digest("hex").slice(0, 10)}`;
    if (byId.has(id)) continue;
    byId.set(id, { id, text, plus: 0, url: page.url, source: page.id });
    added++;
  }
  console.log(`[${page.id}] +${added} (total ${byId.size})`);
}

writeFileSync(OUT, JSON.stringify([...byId.values()], null, 1) + "\n", "utf8");
console.log(`[ok] collected ${byId.size} jokes into ${OUT}`);
