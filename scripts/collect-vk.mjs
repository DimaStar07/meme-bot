// Collect memes from a VK community wall.
//
// Why VK: anekdot.ru's pool is a few hundred safe pictures that were never that
// funny. VK's big humour publics posted thousands of vulgar, genuinely funny
// pictures between 2014 and 2020, and almost nobody reads them now. "Old,
// popular back then" is exactly the brief.
//
// How it works:
//   * VK serves server-rendered HTML only to link-preview crawlers. With a
//     YandexBot user-agent the wall page contains every post's text and photo.
//   * The wall is paginated with ?offset=N. On MDK 0 is today and 137000 is
//     2016, so the deep offsets are the old, forgotten material.
//   * Photo URLs are signed (?cs=WxH&…). The URL must be used verbatim:
//     changing the query invalidates the signature and the download 404s.
//   * VK's photo-list and album endpoints stopped answering the crawler, the
//     wall still does, which is why collection goes through the wall.
//
// Records accumulate by id and are never dropped; verdict stays "unknown"
// until scripts/classify-memes.mjs has read the record.
//
// Usage: node scripts/collect-vk.mjs [--community=mdk] [--from=0] [--to=137000] [--step=2500]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = join(ROOT, "data", "memes");
const POOL = join(DIR, "pool.json");

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);

const COMMUNITIES = {
  mdk: -57846937,
  "4ch": -44116286,
  // Gay/adult-humour publics, found on 15.12.2026 for the channel's new theme.
  humor_gays: -43979821,
  jokesforgays: -180502435,
  geyhub: -207646705,
  esqaslayer: -173233077,
  pub190923061: -190923061,
};
const COMMUNITY = String(args.community || "mdk");
const OWNER = COMMUNITIES[COMMUNITY] ?? COMMUNITIES.mdk;
const FROM = Number(args.from || 0);
const TO = Number(args.to || 137000);
const STEP = Number(args.step || 2500);

const UA = "Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)";

async function page(url) {
  const r = await fetch(url, { headers: { "user-agent": UA, "accept-language": "ru,en;q=0.8" }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return await r.text();
}

function unescapeHtml(s) {
  return s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

// Post photos: the img tag carries the rendered size; the signed URL carries
// the crop. Either one is enough to tell a post picture from an avatar.
function photosFrom(html) {
  const out = new Map();
  for (const m of html.matchAll(/<img[^>]*?\ssrc="(https:\/\/[^"]+?)"([^>]*)>/g)) {
    const url = unescapeHtml(m[1]);
    const attrs = m[2] || "";
    if (!/\/s\/v1\/ig[12]\//.test(url)) continue; // wall photos only
    if (/ava=1/.test(url)) continue;             // community avatar
    let w = Number((/\swidth="(\d+)"/.exec(attrs) || [])[1] || 0);
    let h = Number((/\sheight="(\d+)"/.exec(attrs) || [])[1] || 0);
    if (!w || !h) {
      const crop = /\bcrop=(\d+),(\d+),(\d+),(\d+)/.exec(url);
      if (crop) { w = Number(crop[3]); h = Number(crop[4]); }
    }
    if (w < 400) continue;
    const key = url.split("?")[0];
    if (out.has(key)) continue;
    out.set(key, { url, w, h });
  }
  return [...out.values()];
}

function dateFrom(html) {
  return (/(\d{1,2}-\d{1,2}-\d{4})/.exec(html) || [])[1] || "";
}

mkdirSync(DIR, { recursive: true });
const pool = existsSync(POOL) ? JSON.parse(readFileSync(POOL, "utf8").replace(/^\uFEFF/, "")) : [];
const byId = new Map(pool.map((m) => [String(m.id), m]));

let added = 0;
let emptyStreak = 0;

function add(photo, posted) {
  const path = photo.url.split("?")[0];
  const hash = path.slice(path.lastIndexOf("/") + 1).replace(/\.[a-z]+$/i, "");
  const id = `vk-${COMMUNITY}-${hash}`;
  if (byId.has(id)) return 0;
  byId.set(id, {
    id,
    img: photo.url,
    // Votes on a wall post are not comparable with anekdot.ru's ratings; zero
    // keeps VK material from outranking it, and bot.mjs interleaves the two.
    votes: 0,
    w: photo.w,
    h: photo.h,
    text: "",
    trusted: false,
    verdict: "unknown",
    source: `vk:${COMMUNITY}`,
    posted,
  });
  return 1;
}

for (let off = FROM; off <= TO; off += STEP) {
  let html;
  try {
    html = await page(`https://m.vk.com/wall${OWNER}?offset=${off}`);
  } catch (err) {
    console.log(`[warn] offset ${off}: ${err.message}`);
    continue;
  }
  const photos = photosFrom(html);
  const posted = dateFrom(html);
  if (!photos.length) {
    emptyStreak++;
    console.log(`[${COMMUNITY}] offset ${off}: no photos (${emptyStreak} in a row)`);
    if (emptyStreak >= 5) break;
    await new Promise((r) => setTimeout(r, 1500));
    continue;
  }
  emptyStreak = 0;
  let n = 0;
  for (const ph of photos) n += add(ph, posted);
  added += n;
  console.log(`[${COMMUNITY}] offset ${String(off).padStart(6)} (${posted}): ${photos.length} photos, +${n} (total +${added})`);
  writeFileSync(POOL, JSON.stringify([...byId.values()].sort((a, b) => b.votes - a.votes), null, 1) + "\n", "utf8");
  await new Promise((r) => setTimeout(r, 800));
}

const all = [...byId.values()];
writeFileSync(POOL, JSON.stringify(all.sort((a, b) => b.votes - a.votes), null, 1) + "\n", "utf8");
const stats = {};
for (const m of all) stats[m.verdict || "unknown"] = (stats[m.verdict || "unknown"] || 0) + 1;
console.log(`[ok] pool ${all.length} (+${added}) from ${COMMUNITY}. verdicts ${JSON.stringify(stats)}`);
