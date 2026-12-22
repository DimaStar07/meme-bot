#!/usr/bin/env node
// One-off maintenance (22.12.2026, pass 9): removes the remaining political /
// state-power / ideology jokes that slipped through: #340 (liberal vs stalinist),
// #213.2 (Yeltsin/Galkin), #189.1 (Duma), #198.3 (USA/EU exporting homosexuality),
// #216.3 (Russian vs American submarine), #222.1 (EU asylum), #264.2 (Hillary
// Clinton), #292 (democrat/globalist). Text posts are rewritten via
// editMessageText, same item count, same spoiler flag. New ids/texts are
// recorded in state.json.
const TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
if (!TOKEN || !CHAT_ID) { console.error("[error] TELEGRAM_TOKEN and TELEGRAM_CHAT_ID must be set"); process.exit(1); }
const PLAN = {
  "photos": [],
  "texts": [
    {
      "id": 340,
      "ids": [
        "641485"
      ],
      "html": "Гомосек гомосеку — гей.\n\n© Дмитрий Лавренков\n\n#гейанекдоты #гейюмор #родители"
    },
    {
      "id": 213,
      "ids": [
        "348928"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. Парадокс: гомосексуалисты не могут размножаться, но их становится все\nбольше&#33;\n\n2. \"Мужиков на всех не хватает!\" - оправдывались лесбиянки и жаловались\nгомосексуалисты.\n\n3. Разговор на гей-вечеринке:\n- Ох, вы знаете, мы потеряли Жоржика....\n- Ах, неужто СПИД?&#33;\n- Да нет, всего-навсего геморрой...\n1304, sisop\n\n#гейанекдоты #гейюмор #геймемы"
    },
    {
      "id": 189,
      "ids": [
        "52789"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. - Папа, а кто такой гей?\n- Это тот, кто ищет приключений на свою задницу, сынок!\n\n2. Вообще, конечно, удивительное зрелище, когда пидорасы берутся бороться с гомосексулизмом.\n\n3. - Почему столько лесбиянок развелось?\n- Потому что перевелись настоящие мужчины.\n- А почему столько геев?\n- Я же сказал: перевелись настоящие мужчины.\n\n#гейанекдоты #гейюмор #геймемы"
    },
    {
      "id": 198,
      "ids": [
        "431549"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. Один голубой рассказывает другому:\n- Вчера девушку видел - что-то необыкновенное: личико - небесная фея,\nфигура - супермодель, ноги - от шеи растут. Ты знаешь, первый раз\nв жизни пожалел, что я - голубой, а не лесбиянка&#33;\n\n2. Рассказывает прапорщик:\n- Подкрадываюсь и резко врываюсь в каптерку, если в ней четыре бойца и\nвсе вздрогнули - значит, картежники; если трое и вздрогнули - значит,\nалкаши; если двое и тоже вздрогнули - значит, гомики; а если один и\nне вздрогнул - значит, это ДЕМБЕЛЬ кимарит.\n\n3. Женщины могут добиваться успеха в жизни через постель. Гомосексуализм\nотчасти стер эту сексуальную дискриминацию.\n\n#гейанекдоты #гейюмор #геймемы"
    },
    {
      "id": 216,
      "ids": [
        "93476"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. Два педика говорят:\n- Скажи \"саксафон\".\n- Саксааааааафон&#33;\n- Не, ну ты нормально можешь сказать?\n- Саксааааафон&#33;\n- Да че ты тут&#33; Как мужик скажи, нормально&#33;\n- Саксаааафон&#33; Твою мать&#33;\n\n2. - Тут недавно тест прошел в \"Космо\", и выяснил, что я гей.\n- Как так?? Почему??\n- Потому что проходил тест в \"Космо\".\n\n3. Объявление на дверях гей-клуба. \"Сегодня у нас можно и рыбку съесть\".\n\n#гейанекдоты #гейюмор #геймемы"
    },
    {
      "id": 222,
      "ids": [
        "770555"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. Тихую, красивую, уютную, сытую жизнь в Мухосранске нарушала только легализация однополых браков на другом континенте...\n\n2. Для того, чтобы быть геем нужен ещё один гей,\nа вот пидарасом можно быть в одиночку.\n\n3. Сидит мужик дома… Звонок в дверь. Открывает — на пороге еврей стоит:\n— Пгостите, это не вы вытащили вчега из пгогуби евгейского мальчика?\n— Ну я.\n— А шапочка, пгостите, где?\n\n#гейанекдоты #гейюмор #геймемы"
    },
    {
      "id": 264,
      "ids": [
        "902250"
      ],
      "html": "<b>Топ-2 шутки</b>\n\n1. Подходит Д`Артаньян к Атосу и говорит:\n- Атос, сдается мне, ты просто грязный педик&#33;&#33;\nАтос побагровел, изменился в лице и говорит:\n- Еще никто, никто не смел обращаться ко мне на ты&#33;&#33;&#33;&#33;\n\n2. Говорят, если ты не любишь геев, то ты сам латентный гей. Если следовать этой логике, то я – латентный варёный лук.\n\n#гейанекдоты #гейюмор #геймемы"
    },
    {
      "id": 292,
      "ids": [
        "383087"
      ],
      "html": "Интеллигентный человек никогда не скажет \"пидор\" или \"гомосек\",\nинтеллигентный человек скажет \"труженик тыла\".\nAndrew (c)\n\n#гейанекдоты #гейюмор"
    }
  ]
};
import { readFile } from "node:fs/promises";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const token = TOKEN;
const chatId = CHAT_ID;
const normalizeKey = (text) => String(text || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const canonText = (text) => String(text || "").toLowerCase().replace(/ё/g, "е").replace(/©[^\n]*/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const textHash = (text) => createHash("sha256").update(normalizeKey(text)).digest("hex").slice(0, 24);

async function callJson(method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000),
  });
  const data = await res.json().catch(() => null);
  return { ok: res.ok && !!data?.ok, status: res.status, desc: data?.description || "", retryAfter: data?.parameters?.retry_after ?? null };
}
async function callRetry(method, payload) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const r = await callJson(method, payload);
    if (r.ok) return r;
    const m = /retry after (\d+)/i.exec(r.desc);
    const wait = (r.retryAfter ?? (m ? Number(m[1]) : 0)) * 1000;
    if (r.status === 429 && wait > 0 && attempt < 6) {
      console.log(`[wait] ${method} ${payload.message_id}: 429, retry after ${Math.round(wait / 1000)}s (attempt ${attempt})`);
      await sleep(wait + 1500);
      continue;
    }
    if (r.status >= 500 && attempt < 6) { console.log(`[wait] ${method} ${payload.message_id}: ${r.status}, retry (attempt ${attempt})`); await sleep(4000); continue; }
    return r;
  }
}

async function editMedia(item) {
  const bytes = await readFile(join(ROOT, item.img));
  const type = /\.png$/i.test(item.img) ? "image/png" : /\.webp$/i.test(item.img) ? "image/webp" : "image/jpeg";
  for (let attempt = 1; attempt <= 6; attempt++) {
    const form = new FormData();
    form.set("chat_id", String(chatId));
    form.set("message_id", String(item.id));
    form.set("media", JSON.stringify({ type: "photo", media: "attach://photo", caption: item.caption, parse_mode: "HTML" }));
    form.set("photo", new Blob([bytes], { type }), item.img.split("/").pop());
    const res = await fetch(`https://api.telegram.org/bot${token}/editMessageMedia`, { method: "POST", body: form, signal: AbortSignal.timeout(60000) });
    const data = await res.json().catch(() => null);
    const r = { ok: res.ok && !!data?.ok, status: res.status, desc: data?.description || "", retryAfter: data?.parameters?.retry_after ?? null };
    if (r.ok) return r;
    const m = /retry after (\d+)/i.exec(r.desc);
    const wait = (r.retryAfter ?? (m ? Number(m[1]) : 0)) * 1000;
    if (r.status === 429 && wait > 0 && attempt < 6) {
      console.log(`[wait] editMessageMedia ${item.id}: 429, retry after ${Math.round(wait / 1000)}s (attempt ${attempt})`);
      await sleep(wait + 1500);
      continue;
    }
    if (r.status >= 500 && attempt < 6) { console.log(`[wait] editMessageMedia ${item.id}: ${r.status}, retry (attempt ${attempt})`); await sleep(4000); continue; }
    return r;
  }
}

let mediaOk = 0, mediaSkip = 0, mediaErr = 0, textOk = 0, textSkip = 0, textErr = 0, failed = 0;
console.log(`[info] photos to replace: ${PLAN.photos.length}, text posts to rewrite: ${PLAN.texts.length}`);
for (const item of PLAN.photos) {
  const r = await editMedia(item);
  if (r.ok) { mediaOk++; console.log(`[ok] media #${item.id} <- ${item.cardId}`); }
  else if (/message is not modified/i.test(r.desc)) { mediaSkip++; console.log(`[skip] media #${item.id} not modified`); }
  else if (/message to edit not found/i.test(r.desc)) { mediaSkip++; console.log(`[skip] media #${item.id} not found`); }
  else { mediaErr++; failed++; console.log(`[err] media #${item.id}: ${r.status} ${r.desc}`); }
  await sleep(3200);
}
for (const item of PLAN.texts) {
  const r = await callRetry("editMessageText", { chat_id: chatId, message_id: item.id, text: item.html, parse_mode: "HTML", disable_web_page_preview: true });
  if (r.ok) { textOk++; console.log(`[ok] text #${item.id} <- ${item.ids.join(",")}`); }
  else if (/message is not modified/i.test(r.desc)) { textSkip++; console.log(`[skip] text #${item.id} not modified`); }
  else if (/message to edit not found/i.test(r.desc)) { textSkip++; console.log(`[skip] text #${item.id} not found`); }
  else { textErr++; failed++; console.log(`[err] text #${item.id}: ${r.status} ${r.desc}`); }
  await sleep(3200);
}
console.log(`[done] media ok=${mediaOk} skip=${mediaSkip} err=${mediaErr}; text ok=${textOk} skip=${textSkip} err=${textErr}`);

if (failed) {
  console.log("[warn] some edits failed; state.json NOT updated, fix and re-run");
  process.exit(1);
}
const statePath = join(ROOT, "state.json");
if (existsSync(statePath)) {
  const raw = readFileSync(statePath, "utf8").replace(/^\uFEFF/, "");
  const state = JSON.parse(raw);
  const pubIds = new Set((state.published_ids || []).map(String));
  const pubMem = new Set((state.published_meme_ids || []).map(String));
  const hashes = new Set((state.sent_hashes || []).map(String));
  const texts = state.sent_texts || [];
  const canonSet = new Set(texts.map(canonText));
  let added = 0;
  const addJoke = (id, text) => {
    if (!pubIds.has(String(id))) { state.published_ids.push(String(id)); pubIds.add(String(id)); added++; }
    const h = textHash(text);
    if (!hashes.has(h)) { (state.sent_hashes = state.sent_hashes || []).push(h); hashes.add(h); added++; }
    if (!canonSet.has(canonText(text))) { (state.sent_texts = state.sent_texts || []).push(text); canonSet.add(canonText(text)); added++; }
  };
  for (const p of PLAN.photos) {
    if (!pubMem.has(p.cardId)) { state.published_meme_ids.push(p.cardId); pubMem.add(p.cardId); added++; }
    const h = textHash(p.text);
    if (!hashes.has(h)) { (state.sent_hashes = state.sent_hashes || []).push(h); hashes.add(h); added++; }
    if (!canonSet.has(canonText(p.text))) { (state.sent_texts = state.sent_texts || []).push(p.text); canonSet.add(canonText(p.text)); added++; }
  }
  // only the NEW jokes of each rewritten post: ids in PLAN.texts that were not in published_ids before
          const NEW_IDS = {"all":["52789","93476","348928","383087","431549","641485","770555","902250"]};
  const newTexts = {
  "52789": "- Папа, а кто такой гей?\n- Это тот, кто ищет приключений на свою задницу, сынок!",
  "93476": "Объявление на дверях гей-клуба. \"Сегодня у нас можно и рыбку съесть\".",
  "348928": "\"Мужиков на всех не хватает!\" - оправдывались лесбиянки и жаловались\nгомосексуалисты.",
  "383087": "Интеллигентный человек никогда не скажет \"пидор\" или \"гомосек\",\nинтеллигентный человек скажет \"труженик тыла\".\nAndrew (c)",
  "431549": "Женщины могут добиваться успеха в жизни через постель. Гомосексуализм\nотчасти стер эту сексуальную дискриминацию.",
  "641485": "Гомосек гомосеку — гей.\n\n© Дмитрий Лавренков",
  "770555": "Тихую, красивую, уютную, сытую жизнь в Мухосранске нарушала только легализация однополых браков на другом континенте...",
  "902250": "Говорят, если ты не любишь геев, то ты сам латентный гей. Если следовать этой логике, то я – латентный варёный лук."
};
  for (const id of NEW_IDS.all) addJoke(id, newTexts[id]);
state.updated_at = new Date().toISOString();
  writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");
  console.log(`[state] updated: +${added} records`);
  const NO_GIT = process.env.SKIP_GIT === "1" || process.env.SKIP_GIT === "true";
  if (!NO_GIT) {
    const git = (args) => execFileSync("git", args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" }).trim();
    git(["config", "user.name", "github-actions[bot]"]);
    git(["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
    git(["add", "state.json"]);
    if (git(["status", "--porcelain", "state.json"])) git(["commit", "-m", "chore: cleanup dups pass 9 (state)"]);
    let pushed = false;
    for (let i = 1; i <= 5; i++) {
      try { git(["pull", "--rebase", "--autostash"]); git(["push"]); pushed = true; break; }
      catch (err) { console.log(`[warn] push attempt ${i}/5 failed: ${err.message}`); await sleep(5000); }
    }
    if (!pushed) { console.log("[error] could not push state.json"); process.exit(1); }
    console.log("[state] pushed");
  }
} else {
  console.log("[warn] state.json not found, skipping state update");
}
