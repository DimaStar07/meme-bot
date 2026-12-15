// Collect joke posts from public Telegram channels through the t.me/s/ preview.
//
// t.me is not reachable from the dev machine but is reachable from GitHub
// Actions, so this script is meant to run in the workflow, not locally.
// The preview page is plain HTML: each message is a <div class="tgme_widget_message">
// with the text in .tgme_widget_message_text and the id in data-post="chan/123".
//
// Channels are gay-humour / adult-humour public channels. A missing or empty
// channel is skipped, so the list can be longer than what actually exists.
//
// Output: data/extra5.json [{ id: "tg-<chan>-<msgId>", text, plus, url, source }]
//
// Usage: node scripts/collect-telegram.mjs
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "data", "extra5.json");
mkdirSync(join(ROOT, "data"), { recursive: true });
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";

const CHANNELS = [
  // Big channels first: the small ones above produce a handful of posts.
  "Gif_Love_Gay", "clubRainbow",
  "gayhumor", "gay_humor", "gaymemes", "gay_memes", "lgbt_memes", "lgbtmemes",
  "pidor_jokes", "gayjokes", "gayshumor", "homohumor", "gay_anekdoty",
  "gay_prikol", "pidor_memes", "gayirl", "gayirlmemes", "poshlyi_yumor",
  "poshlye_memy", "memy18", "humor18", "gaylair", "gaybubble", "gayrus",
  "gayhug", "gaymem", "gayhumour", "gaysmotret", "gayanekdot", "lgbt_humor",
];

function decode(s) {
  const map = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " ", "&laquo;": "«", "&raquo;": "»", "&mdash;": "—", "&hellip;": "…" };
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

const byId = new Map();
if (existsSync(OUT)) {
  const prev = JSON.parse(readFileSync(OUT, "utf8").replace(/^\uFEFF/, ""));
  for (const j of prev) byId.set(String(j.id), j);
}

for (const chan of CHANNELS) {
  let html;
  try {
    const r = await fetch(`https://t.me/s/${chan}`, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(25000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    html = await r.text();
  } catch (e) {
    console.log(`[skip] ${chan}: ${e.message}`);
    continue;
  }
  let added = 0;
  // Split on the wrapper, not on "tgme_widget_message": the text div's class
  // also starts with that prefix and would be cut away as a separator.
  for (const part of html.split('class="tgme_widget_message_wrap').slice(1)) {
    const postM = /data-post="([^"]+)"/.exec(part);
    if (!postM) continue;
    const slug = postM[1]; // chan/123
    const textM = /<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(part);
    if (!textM) continue;
    const text = stripHtml(textM[1]);
    if (text.length < 25) continue;
    const viewsM = /<span class="tgme_widget_message_views">([^<]+)</.exec(part);
    const views = viewsM ? viewsM[1] : "";
    const id = `tg-${slug.replace("/", "-")}`;
    if (byId.has(id)) continue;
    byId.set(id, { id, text, plus: 0, views, url: `https://t.me/${slug}`, source: `tg:${chan}` });
    added++;
  }
  console.log(`[${chan}] +${added} (total ${byId.size})`);
  writeFileSync(OUT, JSON.stringify([...byId.values()], null, 1) + "\n", "utf8");
  await new Promise((r) => setTimeout(r, 400));
}

console.log(`[ok] collected ${byId.size} posts into ${OUT}`);
