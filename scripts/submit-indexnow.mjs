// Push the whole site to search engines via IndexNow (Bing, Yandex, Seznam).
// Google ignores IndexNow, but a submitted sitemap plus Bing's index still
// brings traffic; it is the only free way to tell engines about new pages.
//
// The key file must already be deployed (build-site.mjs writes it).
//
// Usage: node scripts/submit-indexnow.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://ironichny-los.surge.sh";
const KEY = "8f3a1c2b9d4e5f60718293a4b5c6d7e8";

const xml = readFileSync(join(ROOT, "site", "sitemap.xml"), "utf8");
const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
if (!urls.length) {
  console.error("[error] sitemap has no urls; run build-site.mjs first");
  process.exit(1);
}

// A brand-new host is rate-limited hard: 201 urls in one request come back 403,
// while two urls are accepted with 202. So send small chunks with a pause and
// stop as soon as the engine starts refusing everything.
const chunks = [];
for (let i = 0; i < urls.length; i += 10) chunks.push(urls.slice(i, i + 10));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0;
let refused = 0;
for (const urlList of chunks) {
  const res = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      host: new URL(SITE).host,
      key: KEY,
      keyLocation: `${SITE}/${KEY}.txt`,
      urlList,
    }),
    signal: AbortSignal.timeout(60000),
  });
  console.log(`[${res.status}] submitted ${urlList.length} urls`);
  if (res.ok) {
    ok += urlList.length;
    refused = 0;
    await sleep(1500);
  } else {
    refused++;
    if (refused >= 3) {
      console.log("[stop] engine keeps refusing, giving up for this run");
      break;
    }
    await sleep(5000);
  }
}

console.log(`[ok] ${ok}/${urls.length} urls submitted`);
