#!/usr/bin/env node
// Read the public channel preview (t.me/s) for all pages, newest to oldest,
// and print one JSON object per message: id, has_photo, text (plain).
// Used from Actions because Telegram is not reachable from the work PC.
// Usage: node scripts/peek-channel.mjs [maxPages=20]
const user = (process.env.CHANNEL_USER || "ironichny_los").replace(/^@/, "");
const maxPages = Number(process.argv[2] || 20);
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36";

function decode(s) {
  return s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;|&#34;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&laquo;/g, "«")
    .replace(/&raquo;/g, "»")
    .replace(/&amp;/g, "&");
}

const seen = new Set();
let before = null;
let pages = 0;
while (pages < maxPages) {
  const url = `https://t.me/s/${user}${before ? `?before=${before}` : ""}`;
  let html = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      html = await res.text();
      break;
    } catch (err) {
      if (attempt === 3) { console.error(`[warn] ${url}: ${err.message}`); break; }
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  if (!html) break;
  const blocks = html.split(/<div class="tgme_widget_message_wrap/).slice(1);
  if (!blocks.length) break;
  const batch = [];
  for (const b of blocks) {
    const idm = b.match(/data-post="[^/]+\/(\d+)"/);
    if (!idm) continue;
    const id = Number(idm[1]);
    if (seen.has(id)) continue;
    seen.add(id);
    // A reply preview carries its own tgme_widget_message_text div before the
    // message's own text, so take the last match in the block.
    const tms = [...b.matchAll(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/g)];
    const tm = tms.length ? tms[tms.length - 1] : null;
    const dt = b.match(/<time[^>]*datetime="([^"]+)"/);
    const photo = /tgme_widget_message_photo_wrap/.test(b);
    const rawHtml = tm ? tm[1].trim() : "";
    batch.push({ id, date: dt ? dt[1] : "", photo, text: tm ? decode(tm[1]).trim() : "", html: rawHtml });
  }
  const ids = batch.map((x) => x.id);
  console.log(JSON.stringify({ page: pages, count: batch.length, min: Math.min(...ids), max: Math.max(...ids) }));
  // One message per line: long lines with all messages of a page get cut by
  // the Actions log viewer.
  for (const x of batch) console.log("MSG " + JSON.stringify(x));
  pages++;
  const minId = Math.min(...ids);
  if (!Number.isFinite(minId) || minId <= 1) break;
  const prev = before;
  before = minId;
  if (prev === before) break;
  await new Promise((r) => setTimeout(r, 1500));
}
console.error(`[ok] pages=${pages} messages=${seen.size}`);
