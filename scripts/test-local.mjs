#!/usr/bin/env node
// Local dry run: builds all three post types and prints what would be sent.
// Nothing is sent to Telegram and state.json is not modified.
import {
  buildAi,
  buildDigest,
  buildMessage,
  buildRubric,
  collectJokes,
  emptyState,
  isPolitical,
  loadState,
  textHash,
} from "./bot.mjs";

const log = (...args) => console.log(...args);

function banner(label) {
  log("");
  log("=".repeat(64));
  log(label);
  log("=".repeat(64));
}

function printPost(post) {
  if (!post) {
    log("(nothing to post)");
    return;
  }
  log(`kind: ${post.kind}`);
  log(`length: ${post.text.length} chars (limit 4096)`);
  if (post.kind === "digest") log(`rated: ${post.rated} (title by rating: ${post.rated})`);
  if (post.kind === "rubric") log(`themed: ${post.themed} (theme: ${post.theme})`);
  log("--- message ---");
  log(post.text);
  log("---------------");
  log(`ids: ${JSON.stringify(post.ids)}`);
  log(`hashes: ${JSON.stringify(post.hashes)}`);
  log(`reply_markup: ${post.reply_markup ? JSON.stringify(post.reply_markup) : "none"}`);
}

async function main() {
  banner("0/3 CHECK: isPolitical filter");
  const politicalSamples = [
    "Актёр Дюжев пошёл бы на СВО хоть завтра, но ему хомячка не с кем оставить",
    "Инфляция 2026: власти обещают, что цены вырастут умеренно",
    "Путин подписал новый указ о мобилизации",
    "Госдума приняла закон о санкциях против санкций",
  ];
  const everydaySamples = [
    "Начальник сказал, что я незаменим. Теперь боюсь идти в отпуск.",
    "Жена попросила не храпеть — теперь я храплю по расписанию",
    "Тёща приехала на день, а осталась на дачный сезон",
    "В школе задали сочинение про семью, я написал про свою лень",
  ];
  let politicalOk = 0;
  let everydayOk = 0;
  for (const s of politicalSamples) {
    const got = isPolitical(s);
    if (got) politicalOk++;
    log(`[political ${got ? "OK" : "FAIL"}] ${s}`);
  }
  for (const s of everydaySamples) {
    const got = isPolitical(s);
    if (!got) everydayOk++;
    log(`[everyday ${!got ? "OK" : "FAIL"}] ${s}`);
  }
  log(`isPolitical: ${politicalOk}/${politicalSamples.length} political detected, ${everydayOk}/${everydaySamples.length} everyday kept`);

  let state = emptyState();
  try {
    const disk = loadState();
    log(`[info] loaded state.json (cycle=${disk.cycle}, ids=${disk.published_ids.length}); test uses a copy`);
    state = { ...emptyState(), published_ids: [...disk.published_ids], sent_hashes: [...disk.sent_hashes] };
  } catch (err) {
    log(`[warn] state.json not loaded (${err.message}); using empty state`);
  }

  banner("1/3 DIGEST");
  const jokes = await collectJokes(log);
  log(`[info] collected ${jokes.length} unique jokes`);
  const digest = buildDigest(jokes, state);
  printPost(digest);
  if (digest) {
    state.published_ids.push(...digest.ids);
    state.sent_hashes.push(...digest.hashes);
  }

  banner("1b CHECK: digest without ratings must not say «Топ»");
  const unrated = jokes.slice(0, 5).map((j) => ({ ...j, score: 0 }));
  const unratedDigest = buildDigest(unrated, state);
  if (unratedDigest) log(`title: ${unratedDigest.text.split("\n")[0].replace(/<[^>]+>/g, "")}`);
  else log("(no fresh items for the synthetic check)");

  banner("2/3 RUBRIC");
  const now = new Date();
  const wd = new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", weekday: "long" }).format(now);
  log(`[info] today (Moscow): ${wd}`);
  const rubric = buildRubric(jokes, state, now);
  printPost(rubric);
  if (rubric) {
    state.published_ids.push(...rubric.ids);
    state.sent_hashes.push(...rubric.hashes);
  }

  banner("2b CHECK: truncation and escaping at the 4096 limit");
  const longJoke = {
    kind: "rubric",
    text: "",
    ids: ["test-long"],
    hashes: [],
  };
  const longRaw = "А".repeat(3990) + " & <b>конец</b> " + "Б".repeat(200);
  const built = buildMessage("<b>Длинная шутка</b>\n\n", longRaw);
  longJoke.text = built;
  log(`long message length: ${built.length} (must be <= 4096)`);
  log(`ends with ellipsis: ${built.endsWith("…")}`);
  log(`no broken entity (&amp without ;): ${!/&(?!amp;|lt;|gt;)/.test(built)}`);

  banner("3/3 AI (real request to text.pollinations.ai, one per run)");
  const ai = await buildAi(log, state);
  printPost(ai);
  if (ai) state.sent_hashes.push(...ai.hashes);

  banner("SUMMARY");
  log(`digest: ${digest ? "ok" : "skipped"}`);
  log(`rubric: ${rubric ? "ok" : "skipped"}`);
  log(`ai: ${ai ? "ok" : "skipped"}`);
  if (ai) log(`ai hash: ${textHash(ai.aiText)}`);
  log("No messages were sent to Telegram (dry run).");
}

await main();
