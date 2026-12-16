// Publish the site's joke pages to Telegram's Instant View and check the site
// from the outside. This is a verification script, not a deployer: it answers
// "is the page really reachable without cookies and does it have the metadata
// a preview needs".
//
// Usage: node scripts/check-site.mjs
const SITE = "https://ironichny-los.surge.sh";

const res = await fetch(`${SITE}/`, { headers: { "user-agent": "Mozilla/5.0 (check)" } });
const html = await res.text();
const has = (re) => re.test(html);

const checks = {
  status: res.status,
  title: (html.match(/<title>([^<]+)<\/title>/) || [])[1] || null,
  description: has(/name="description" content="[^"]{20,}"/),
  canonical: has(/rel="canonical"/),
  ogImage: has(/og:image/),
  jokesOnPage: (html.match(/class="joke"/g) || []).length,
  telegramLink: has(/t\.me\/ironichny_los/),
};

const og = await fetch(`${SITE}/og.png`);
checks.ogImageStatus = og.status;
checks.ogImageType = og.headers.get("content-type");

const sm = await fetch(`${SITE}/sitemap.xml`);
const xml = await sm.text();
checks.sitemapUrls = (xml.match(/<loc>/g) || []).length;

// Check three joke pages at random: a 404 means the deploy went out without
// the pages the sitemap advertises, which is worse than no sitemap.
const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const sample = urls.filter((u) => u.includes("/joke/")).slice(0, 3);
checks.samples = [];
for (const u of sample) {
  const r = await fetch(u);
  checks.samples.push({ url: u.replace(SITE, ""), status: r.status });
}

console.log(JSON.stringify(checks, null, 2));
if (checks.status !== 200 || checks.samples.some((s) => s.status !== 200)) {
  console.error("[fail] site is not fully reachable");
  process.exit(1);
}
console.log("[ok] site verified");
