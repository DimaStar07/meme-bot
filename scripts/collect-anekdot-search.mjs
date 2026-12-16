// Harvest anekdot.ru's SEARCH results for every gay-related query.
//
// The category crawl (collect-anekdoty-all.mjs) walks 141 thematic sections,
// but a joke that mentions gays can live in any section — story, office,
// family — or in "all". Search indexes the full text of every joke, so querying
// "гей", "гомосек", "пидор", "лесби", "транс" directly digs out exactly the
// material the channel is about. This is the source of real, time-tested
// bоян anecdotes rather than generated text.
//
// Search URL: /search/?query=<q>&xcnt=20&max_len=0&order=0&mode=any&ch[j]=on&page=N
// Pages run to ~15 per query (the site stops returning results after that).
//
// Output: data/search-gay.json  [{ id: "anr-<id>", text, plus, url, source }]
//
// Usage: node scripts/collect-anekdot-search.mjs [--pages=15]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "data", "search-gay.json");
mkdirSync(join(ROOT, "data"), { recursive: true });
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);
const MAX_PAGES = Number(args.pages || 15);
const PAUSE_MS = Number(args.pause || 700);

const QUERIES = [
  "гей", "геи", "гея", "геев", "геями", "геям", "гею",
  "гомосек", "гомосексуал", "гомосексуалист", "гомосексуализм",
  "пидор", "пидорас", "педик", "педераст", "гомик", "голубой",
  "лесби", "лесбиян", "лесбиянки",
  "транс", "трансгендер", "трансвестит",
  "гей-парад", "гей-пара", "гей-клуб", "гей-свадьба", "гей-брак",
  "однополая", "однополый", "каминг-аут", "первый парень", "гей-бар",
  "прайд", "радужный", "нетрадиционн", "секс-меньшинств", "гейство",
];

function decode(s) {
  const map = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " ", "&laquo;": "«", "&raquo;": "»", "&mdash;": "—", "&ndash;": "–", "&hellip;": "…" };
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

// The search results carry the same markup as the category pages: each joke
// block is <div class="topicbox" data-id="<joke id>">, the body is in
// <div class="text">...</div>, then <div class="tags"> and <div class="votingbox">.
// The first "id" attribute is the position in the issue, NOT the joke id, so
// data-id must be used — and the text is cut at the first </div>, otherwise
// the tags (and the author name) leak into the joke text.
function parsePage(html) {
  const out = [];
  for (const part of html.split(/<div class="topicbox"/).slice(1)) {
    const idM = /data-id="(-?\d+)"/.exec(part);
    const textM = /<div class="text">([\s\S]*?)<\/div>/.exec(part);
    if (!idM || !textM) continue;
    const text = stripHtml(textM[1]);
    if (text.length < 20) continue;
    const plusM = /data-r="([^"]*)"/.exec(part);
    let plus = 0;
    if (plusM) {
      const nums = plusM[1].split(";").map((x) => Number(x)).filter((x) => Number.isFinite(x));
      if (nums.length) plus = nums[0];
    }
    out.push({
      id: `anr-${idM[1]}`,
      text,
      plus,
      url: `https://www.anekdot.ru/id/${idM[1]}/`,
      source: "anekdot-search",
    });
  }
  return out;
}

const byId = new Map();
if (existsSync(OUT)) {
  for (const j of JSON.parse(readFileSync(OUT, "utf8").replace(/^\uFEFF/, ""))) {
    byId.set(String(j.id), j);
  }
}
let have = byId.size;
console.log(`[start] ${QUERIES.length} queries, ${have} already collected`);

const queue = [];
for (const q of QUERIES) {
  for (let p = 1; p <= MAX_PAGES; p++) queue.push({ q, p });
}

let done = 0;
for (let i = 0; i < queue.length; i++) {
  const { q, p } = queue[i];
  const url =
    `https://www.anekdot.ru/search/?query=${encodeURIComponent(q)}` +
    `&xcnt=20&max_len=0&order=0&mode=any&ch%5Bj%5D=on&page=${p}`;
  let html = "";
  let ok = false;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(25000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      html = await r.text();
      ok = true;
      break;
    } catch (err) {
      if (attempt === 3) console.log(`[warn] ${q} p${p}: ${String(err.message).slice(0, 50)}`);
      await new Promise((res) => setTimeout(res, 1200 * attempt));
    }
  }
  done++;
  if (!ok) continue;
  const jokes = parsePage(html);
  let added = 0;
  for (const j of jokes) {
    if (byId.has(j.id)) continue;
    byId.set(j.id, j);
    added++;
  }
  have += added;
  // No results at all on this page: the rest of the pages for this query are
  // empty too, so skip ahead. Saves ~90% of the requests.
  if (jokes.length === 0) {
    i += MAX_PAGES - p;
  }
  if (done % 20 === 0 || added > 0) {
    console.log(`[${done}/${queue.length}] "${q}" p${p}: +${added} (total ${byId.size})`);
  }
  if (added > 0) {
    writeFileSync(OUT, JSON.stringify([...byId.values()], null, 1) + "\n", "utf8");
  }
  await new Promise((res) => setTimeout(res, PAUSE_MS));
}

writeFileSync(OUT, JSON.stringify([...byId.values()], null, 1) + "\n", "utf8");
console.log(`[ok] collected ${byId.size} search jokes -> data/search-gay.json`);
