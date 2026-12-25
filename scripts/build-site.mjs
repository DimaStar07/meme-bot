// Build a small public landing page for the channel: the jokes themselves,
// each one its own URL, so the site can rank for "гей анекдоты" and push
// visitors into Telegram.
//
// The page is generated from the same pool the bot posts, so there is no
// second content source to maintain. Only "ok" verdicts are used.
//
// Output: site/index.html, site/joke/<id>.html, site/sitemap.xml, site/robots.txt
//
// Usage: node scripts/build-site.mjs [--limit=200]
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isGayJoke, isPolitical, escapeHtml } from "./bot.mjs";
import { replaceNames } from "./names.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "site");
const SITE = "https://ironichny-los.surge.sh";
const CHANNEL = "https://t.me/ironichny_los";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);
const LIMIT = Number(args.limit || 300);

const pool = JSON.parse(readFileSync(join(ROOT, "data", "pool.json"), "utf8").replace(/^\uFEFF/, ""));
const filter = JSON.parse(readFileSync(join(ROOT, "data", "pool-filter.json"), "utf8").replace(/^\uFEFF/, ""));

// The landing page should show the funniest jokes, not the top-rated archive
// ones: rank-jokes.mjs scores dialogue shape and punchline placement. If the
// ranking has not been built yet, fall back to the rating sort.
const rankedPath = join(ROOT, "data", "best-jokes.json");
let jokes;
if (existsSync(rankedPath) && !args.byRating) {
  jokes = JSON.parse(readFileSync(rankedPath, "utf8").replace(/^\uFEFF/, "")).slice(0, LIMIT);
} else {
  jokes = pool
    .filter((j) => (filter[String(j.id)] || {}).verdict === "ok")
    .filter((j) => isGayJoke(j.text) && !isPolitical(j.text))
    .filter((j) => j.text.length >= 40 && j.text.length <= 900)
    .sort((a, b) => (b.plus || 0) - (a.plus || 0))
    .slice(0, LIMIT);
}

// Owner's rule: person names in published jokes are replaced with the
// channel cast, on the site and in its RSS feed too, not only in Telegram.
jokes = jokes.map((j) => ({ ...j, text: replaceNames(j.text) }));

if (jokes.length === 0) {
  console.error("[error] no jokes to build the site from");
  process.exit(1);
}

mkdirSync(join(OUT, "joke"), { recursive: true });
// Rebuild is the source of truth: old joke/og pages from the previous top list
// must not linger (generated jokes were retired and left dead pages behind).
for (const dir of ["joke", "page"]) {
  const p = join(OUT, dir);
  if (!existsSync(p)) continue;
  for (const f of readdirSync(p)) if (f.endsWith(".html") || f.endsWith(".png")) unlinkSync(join(p, f));
}

const slug = (id) => String(id).replace(/[^a-zA-Z0-9_-]/g, "");

const STYLE = `
:root{--bg:#0f0f12;--card:#17171c;--ink:#ececf1;--dim:#9a9aa6;--accent:#ffcf4d}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 -apple-system,Segoe UI,Roboto,sans-serif}
.wrap{max-width:720px;margin:0 auto;padding:32px 20px 80px}
header{padding:24px 0 8px}
h1{font-size:30px;line-height:1.2;margin:0 0 10px}
.lead{color:var(--dim);margin:0 0 26px}
.cta{display:inline-block;background:var(--accent);color:#161616;font-weight:700;text-decoration:none;padding:13px 22px;border-radius:12px}
.cta:hover{filter:brightness(1.08)}
.joke{background:var(--card);border-radius:14px;padding:20px 22px;margin:0 0 14px;white-space:pre-wrap}
.joke a{color:var(--accent)}
.num{color:var(--dim);font-size:13px;margin-bottom:6px}
footer{margin-top:40px;color:var(--dim);font-size:14px}
footer a{color:var(--accent)}
.jl{color:inherit;text-decoration:none}
.jl:hover{text-decoration:underline}
.pager{display:flex;gap:16px;align-items:center;justify-content:center;margin:26px 0;font-size:15px}
.pager a{color:var(--accent);text-decoration:none}
.dim{color:var(--dim)}
.share{display:flex;gap:12px;flex-wrap:wrap;margin-top:26px}
.cta2{background:transparent;border:1px solid var(--accent);color:var(--accent)}
.topics{display:flex;flex-wrap:wrap;gap:8px;margin-top:20px}
.topics a{font-size:14px;padding:6px 12px;border:1px solid var(--accent);border-radius:20px;color:var(--accent);text-decoration:none}
`;

function page({ title, description, body, canonical, ld, ogImage }) {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${canonical}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:type" content="website">
<meta property="og:image" content="${ogImage || `${SITE}/og.png`}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${ogImage || `${SITE}/og.png`}">
<script type="application/ld+json">${JSON.stringify(ld)}</script>
<style>${STYLE}</style>
</head>
<body><div class="wrap">${body}</div></body>
</html>`;
}

const TOPICS = [
  { slug: "gey-parad", title: "Гей-парад", re: /гей[- ]?парад|парад|радуг|прайд/i },
  { slug: "kaming-aut", title: "Каминг-аут", re: /каминг[- ]?аут|признал|призналс|открылс|сказал.*гей|мама, я гей/i },
  { slug: "gay-klub", title: "Гей-клуб", re: /гей[- ]?клуб|клуб|бармен|танцпол|фейс[- ]?контрол/i },
  { slug: "svidanie", title: "Свидание", re: /свидан|встреча|познакоми|первое свидан/i },
  { slug: "rabota", title: "Работа", re: /начальник|шеф|коллег|работ|собеседован|увол|офис/i },
  { slug: "roditeli", title: "Родители", re: /мама|папа|отец|мать|родител|бабушк|дедушк/i },
  { slug: "armiya", title: "Армия", re: /арми|военн|солдат|казарм|сержант|прапор/i },
  { slug: "vrach", title: "Врач", re: /врач|доктор|больниц|аптек|терапевт|анализ/i },
  { slug: "sportzal", title: "Спортзал", re: /спортзал|фитнес|качалк|тренажер|тренер/i },
  { slug: "svadba", title: "Свадьба", re: /свадьб|жених|венчан|брак|загс/i },
  { slug: "znakomstva", title: "Знакомства", re: /приложен|интернет|тикток|сайт знаком|анкет|переписк/i },
  { slug: "byvshiy", title: "Бывший", re: /бывш|экс[- ]?|расстал|разошлис/i },
];

const PER_PAGE = 50;
const pages = [];
for (let i = 0; i < jokes.length; i += PER_PAGE) pages.push(jokes.slice(i, i + PER_PAGE));

function pager(current, total) {
  if (total <= 1) return "";
  const link = (n) => (n === 1 ? "/" : `/page/${n}.html`);
  const parts = [];
  if (current > 1) parts.push(`<a href="${link(current - 1)}">← Новее</a>`);
  parts.push(`<span class="dim">Страница ${current} из ${total}</span>`);
  if (current < total) parts.push(`<a href="${link(current + 1)}">Старее →</a>`);
  return `<nav class="pager">${parts.join(" ")}</nav>`;
}

const jokeList = (list, offset) =>
  list
    .map(
      (j, i) =>
        `<article class="joke"><div class="num">№${offset + i + 1}</div><a class="jl" href="/joke/${slug(j.id)}.html">${escapeHtml(j.text)}</a></article>`
    )
    .join("\n");

const pageHtml = (n) => {
  const list = pages[n - 1];
  const title =
    n === 1
      ? "Гей-анекдоты — свежие шутки каждый день"
      : `Гей-анекдоты — страница ${n}`;
  const description =
    n === 1
      ? "Коллекция коротких гей-анекдотов: гей-парад, гей-клуб, каминг-аут, два парня на свидании. Каждый день новые шутки в Telegram-канале @ironichny_los."
      : `Гей-анекдоты, страница ${n}: шутки ${(n - 1) * PER_PAGE + 1}–${Math.min(n * PER_PAGE, jokes.length)} из ${jokes.length}.`;
  const body = `
<header>
<h1>${n === 1 ? "Гей-анекдоты — свежие каждый день" : `Гей-анекдоты — страница ${n}`}</h1>
<p class="lead">Короткие шутки про геев, гей-парады, каминг-аут и всё, над чем смеётся сам канал. Только юмор, без новостей и политики.</p>
<a class="cta" href="${CHANNEL}">Открыть канал в Telegram</a>
<nav class="topics">${TOPICS.map((t) => `<a href="/tema/${t.slug}.html">${t.title}</a>`).join("")}</nav>
</header>
${jokeList(list, (n - 1) * PER_PAGE)}
${pager(n, pages.length)}
<footer><a href="/about.html">О канале</a> · Ещё шутки — <a href="${CHANNEL}">@ironichny_los</a></footer>`;
  return page({
    title,
    description,
    body,
    canonical: n === 1 ? `${SITE}/` : `${SITE}/page/${n}.html`,
    ld: {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: title,
      description,
      url: n === 1 ? `${SITE}/` : `${SITE}/page/${n}.html`,
      inLanguage: "ru",
      isPartOf: { "@type": "WebSite", name: "Гей-анекдоты", url: `${SITE}/` },
      mainEntity: {
        "@type": "ItemList",
        numberOfItems: list.length,
        itemListElement: list.slice(0, 20).map((j, i) => ({
          "@type": "ListItem",
          position: (n - 1) * PER_PAGE + i + 1,
          url: `${SITE}/joke/${slug(j.id)}.html`,
        })),
      },
      sameAs: [CHANNEL],
    },
  });
};

writeFileSync(join(OUT, "index.html"), pageHtml(1), "utf8");
if (pages.length > 1) {
  const { mkdirSync } = await import("node:fs");
  mkdirSync(join(OUT, "page"), { recursive: true });
  for (let n = 2; n <= pages.length; n++) {
    writeFileSync(join(OUT, "page", `${n}.html`), pageHtml(n), "utf8");
  }
}

for (const j of jokes) {
  const s = slug(j.id);
  const pageUrl = `${SITE}/joke/${s}.html`;
  // A share button is the whole viral loop on the web: a reader who laughs
  // sends the link to a friend, and that friend is a new reader. The Telegram
  // share URL opens the app's "forward to" picker directly.
  const shareText = encodeURIComponent(j.text.slice(0, 200));
  const shareLink = `https://t.me/share/url?url=${encodeURIComponent(pageUrl)}&text=${shareText}`;
  const body = `
<header>
<h1>Гей-анекдот</h1>
</header>
<article class="joke">${escapeHtml(j.text)}</article>
<p class="share"><a class="cta" href="${shareLink}" rel="nofollow">Переслать другу 🦌</a>
<a class="cta cta2" href="${CHANNEL}">Ещё шутки в Telegram</a></p>
<footer><a href="/">Все анекдоты</a> · <a href="/about.html">О канале</a> · <a href="${CHANNEL}">@ironichny_los</a></footer>`;
  writeFileSync(
    join(OUT, "joke", `${s}.html`),
    page({
      title: `${j.text.slice(0, 60).replace(/\n/g, " ")}… — гей-анекдот`,
      description: j.text.slice(0, 150).replace(/\n/g, " "),
      body,
      canonical: pageUrl,
      // If the per-joke preview was not rendered (very long text), fall back
      // to the site preview instead of a link to a missing file.
      ogImage: existsSync(join(OUT, "og", `${s}.png`)) ? `${SITE}/og/${s}.png` : undefined,
      ld: {
        "@context": "https://schema.org",
        "@type": "Quotation",
        text: j.text,
        inLanguage: "ru",
        url: `${SITE}/joke/${s}.html`,
        isPartOf: { "@type": "WebSite", name: "Гей-анекдоты", url: `${SITE}/` },
      },
    }),
    "utf8"
  );
}



const temaDir = join(OUT, "tema");
mkdirSync(temaDir, { recursive: true });
// Drop pages from previous builds: a topic that no longer has 5 archive jokes
// would otherwise stay online with dead links.
for (const f of readdirSync(temaDir)) if (f.endsWith(".html")) unlinkSync(join(temaDir, f));

for (const t of TOPICS) {
  const list = jokes.filter((j) => t.re.test(j.text)).slice(0, 60);
  if (list.length < 5) continue;
  const body = `
<header>
<h1>Гей-анекдоты про ${t.title.toLowerCase()}</h1>
<p class="lead">Подборка шуток на тему «${t.title.toLowerCase()}»: ${list.length} штук из архива канала. Каждый день новые — в Telegram.</p>
<a class="cta" href="${CHANNEL}">Открыть канал в Telegram</a>
</header>
${jokeList(list, 0)}
<footer><a href="/">Все анекдоты</a> · <a href="/about.html">О канале</a> · <a href="${CHANNEL}">@ironichny_los</a></footer>`;
  writeFileSync(
    join(temaDir, `${t.slug}.html`),
    page({
      title: `Гей-анекдоты про ${t.title.toLowerCase()} — подборка`,
      description: `Шутки про ${t.title.toLowerCase()}: ${list.length} анекдотов из канала «Гей-анекдоты | Ироничный лось». Только юмор, без политики.`,
      body,
      canonical: `${SITE}/tema/${t.slug}.html`,
      ld: {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: `Гей-анекдоты про ${t.title.toLowerCase()}`,
        url: `${SITE}/tema/${t.slug}.html`,
        inLanguage: "ru",
        isPartOf: { "@type": "WebSite", name: "Гей-анекдоты", url: `${SITE}/` },
      },
    }),
    "utf8"
  );
}

const urls = [
  `${SITE}/`,
  `${SITE}/about.html`,  ...Array.from({ length: Math.max(0, pages.length - 1) }, (_, i) => `${SITE}/page/${i + 2}.html`),
  ...jokes.map((j) => `${SITE}/joke/${slug(j.id)}.html`),
  ...TOPICS.map((t) => `${SITE}/tema/${t.slug}.html`),
];
writeFileSync(
  join(OUT, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u}</loc></url>`).join("\n")}
</urlset>
`,
  "utf8"
);
writeFileSync(join(OUT, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`, "utf8");

// A plain "about" page: search engines treat it as a trust signal, and a human
// landing on a joke page from Google can check what this place is.
writeFileSync(
  join(OUT, "about.html"),
  page({
    title: "О канале «Гей-анекдоты»",
    description: "Что это за канал, откуда берутся шутки и почему здесь только гей-юмор без новостей и политики.",
    canonical: `${SITE}/about.html`,
    body: `
<header><h1>О канале</h1></header>
<article class="joke">«Гей-анекдоты | Ироничный лось» — канал коротких шуток про геев: гей-парад, каминг-аут, гей-клуб, два парня на свидании, «пидор» как ругательство.

Здесь нет новостей, политики, жалоб на власть и церковь. Только юмор.

Новая шутка выходит каждые 30 минут. Каждое третье сообщение прячет пасхалку под спойлером.

Шутки берутся из открытых архивов анекдотов и дописываются моделью, а потом фильтруются: мусор, латиница, обрывки и повторы не доходят до ленты. Картинки-мемы — из открытых источников и собственной отрисовки.

Всё то же самое можно читать без Telegram: этот сайт обновляется вместе с каналом.</article>
<p style="margin-top:26px"><a class="cta" href="${CHANNEL}">Открыть канал в Telegram</a></p>
<footer><a href="/">Все анекдоты</a> · <a href="${CHANNEL}">@ironichny_los</a></footer>`,
    ld: {
      "@context": "https://schema.org",
      "@type": "AboutPage",
      name: "О канале «Гей-анекдоты»",
      url: `${SITE}/about.html`,
      inLanguage: "ru",
      isPartOf: { "@type": "WebSite", name: "Гей-анекдоты", url: `${SITE}/` },
    },
  }),
  "utf8"
);

// RSS: joke aggregators, auto-reposters and Telegram mirrors subscribe to a
// feed, not to a sitemap. Google can take months; a feed spreads within days
// because other people's bots poll it on their own schedule.
function xml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
const FEED_N = Math.min(jokes.length, 100);
writeFileSync(
  join(OUT, "feed.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>Гей-анекдоты — свежие шутки</title>
<link>${SITE}/</link>
<atom:link href="${SITE}/feed.xml" rel="self" type="application/rss+xml"/>
<description>Короткие гей-анекдоты и мемы. Новые каждый день.</description>
<language>ru</language>
<lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${jokes
  .slice(0, FEED_N)
  .map(
    (j) => `<item>
<title>${xml(j.text.split("\n")[0].slice(0, 90))}</title>
<link>${SITE}/joke/${slug(j.id)}.html</link>
<guid isPermaLink="true">${SITE}/joke/${slug(j.id)}.html</guid>
<description>${xml(j.text)}</description>
<pubDate>${new Date().toUTCString()}</pubDate>
</item>`
  )
  .join("\n")}
</channel>
</rss>
`,
  "utf8"
);
// Point the HTML head at the feed so readers discover it automatically.
for (const f of ["index.html"]) {
  const p = join(OUT, f);
  let h = readFileSync(p, "utf8");
  if (!h.includes("application/rss+xml")) {
    h = h.replace(
      "</head>",
      `<link rel="alternate" type="application/rss+xml" title="Гей-анекдоты" href="${SITE}/feed.xml">\n</head>`
    );
    writeFileSync(p, h, "utf8");
  }
}

// IndexNow: the key file proves domain ownership, scripts/submit-indexnow.mjs
// then pushes every URL to Bing/Yandex at once.
const INDEXNOW_KEY = "8f3a1c2b9d4e5f60718293a4b5c6d7e8";
writeFileSync(join(OUT, `${INDEXNOW_KEY}.txt`), INDEXNOW_KEY, "ascii");

console.log(`[ok] site built: 1 index + ${jokes.length} joke pages + sitemap`);
