#!/usr/bin/env node
// One-off maintenance (22.12.2026, pass 4): clean up the last repeats and the
// political/religious jokes that slipped through before the topic filter was
// widened. Old photo cards are replaced via editMessageMedia, text posts are
// rewritten via editMessageText (no deletions, so the spoiler rhythm is kept).
// Every replacement was checked: gay, non-political, not a repeat of anything
// already in the channel. New ids/texts are recorded in state.json.
const TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
if (!TOKEN || !CHAT_ID) { console.error("[error] TELEGRAM_TOKEN and TELEGRAM_CHAT_ID must be set"); process.exit(1); }
const PLAN = {
  "photos": [
    {
      "id": 251,
      "cardId": "card-vsa-4026",
      "img": "data/memes/img/card-vsa-4026.png",
      "text": "Голубой записался в футбольный клуб — и сразу стал суперзвездой: в каждом матче забивает по нескольку голов, дает пасы, и т. д. После очередной победы его одолевают журналисты:\n— Скажите, когда вы полюбили футбол?\n— Я? Футбол? Да я ненавижу эту грубую и дикую игру!\nЖурналисты в непонятках:\n— Зачем же вы тогда играете?\nГей (смущенно):\n— Мне нравится, когда ребята обнимают и целуют меня после гола…",
      "caption": "#гейанекдоты #гейюмор #геймемы"
    },
    {
      "id": 257,
      "cardId": "card-694463",
      "img": "data/memes/img/card-694463.png",
      "text": "Двое голубых идут по улице и видят пса, лижущего себе яйца.\nОдин говорит другому:\n- Милый, я тоже так хотел бы.\nВторой отвечает:\n- Сладкий мой, боюсь, что он тебя укусит.",
      "caption": "#гейанекдоты #гейюмор #геймемы\n\n<tg-spoiler>Любопытный пидор</tg-spoiler>"
    },
    {
      "id": 320,
      "cardId": "card-618604",
      "img": "data/memes/img/card-618604.png",
      "text": "- Боцман! К нам на корабль прислали новобранца с нетрадиционной ориентацией. Куда его?\n- Впередсмотрящим!..",
      "caption": "#гейанекдоты #гейюмор #геймемы\n\n<tg-spoiler>Любопытный пидор</tg-spoiler>"
    }
  ],
  "texts": [
    {
      "id": 268,
      "ids": [
        "anr-72304"
      ],
      "html": "Говорят нынче статистика такова, что 1 из 4 мужиков — гей. У меня вот есть три друга.. Надеюсь, что это Вася. Он такой милаха!\n\n#гейанекдоты #гейюмор"
    },
    {
      "id": 273,
      "ids": [
        "anr-3047",
        "anr-45860"
      ],
      "html": "<b>Топ-2 шутки</b>\n\n1. К командиру роты заходит старшина.\n— Товарищ капитан, у нас в роте \"голубые\" завелись.\n— Откуда Вы знаете?\n— А у меня кто—то косметичку спер.\n\n2. — Так вы типа геи?\n— Саша гей, а я просто не против.\n\n#гейанекдоты #гейюмор #геймемы"
    },
    {
      "id": 309,
      "ids": [
        "305944",
        "anr-72802",
        "anr-72186"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. - Вася! Как ты попал в больницу?\n- Понимаешь, иду я по улице... Смотрю здоровые мужики - обнимаются, целуются... Я спросил: Это гей-парад? Оказалось - день ВДВ....\n\n2. Натурал — это гей нетрадиционной ориентации.\n\n3. Надпись на входе в гей—клуб:\n— Вход сзади.\n\n#гейанекдоты #гейюмор #геймемы"
    },
    {
      "id": 312,
      "ids": [
        "anr-2986",
        "anr-2922",
        "anr-286909"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. — Вчера выяснилось, что мой парень — гей.\n— Я обалдел, когда узнал.\n\n2. — А я бы в гей—клуб сходил, никогда не видел настоящих геев...\n— Что, всё одни пидарасы попадаются?\n\n3. Один гомосексуалист - другому:\n- Знаешь, Петя у меня взял в долг 100 долларов и не отдает.\n- Вот гетеросексуал!\n\n#гейанекдоты #гейюмор #геймемы"
    },
    {
      "id": 313,
      "ids": [
        "anr-76746"
      ],
      "html": "— Как вы смотрите на отношения геев и лесбиянок?\n— В HD—качестве.\n\n#гейанекдоты #гейюмор"
    },
    {
      "id": 315,
      "ids": [
        "anr-509724",
        "anr-21104",
        "anr-73255"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. Народная водительская мудрость:\n\nТа полоса быстрее где нас нет\nКто полосу меняет - тот мудак\nКто без поворотника полосу меняет - тот пидорас\n\n2. — Я видел, как ты вчера из гей—клуба выходил.\n— Я—то выходил, а ты чего остался?\n\n3. — Наташа, нам нужно расстаться.\n— Но Почему?\n— Ты гей.\n\n#гейанекдоты #гейюмор #геймемы"
    },
    {
      "id": 321,
      "ids": [
        "anr-24802",
        "anr-76782",
        "596556"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. Марь Иванна на уроке физики:\n— Вовочка, в принципе в твоей работе все верно, но Гей—Люссак это имя собственное, а не половая ориентация ученого...\n\n2. У каждого хирурга есть своё маленькое кладбище.\nУ каждого проктолога есть свой маленький гей—клуб.\n\n3. Статистика утверждает, что каждый четвёртый мужчина - гей. Мне кажется, что в нашей компании это Вадик, он такой милый...\n\n#гейанекдоты #гейюмор #геймемы"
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
  const NEW_IDS = {"anr":["anr-72304","anr-45860","anr-72802","anr-72186","anr-2986","anr-2922","anr-76746","anr-21104","anr-73255","anr-24802","anr-76782","596556"]};
  const newTexts = new Map({"596556":"Статистика утверждает, что каждый четвёртый мужчина - гей. Мне кажется, что в нашей компании это Вадик, он такой милый...","anr-72304":"Говорят нынче статистика такова, что 1 из 4 мужиков — гей. У меня вот есть три друга.. Надеюсь, что это Вася. Он такой милаха!","anr-45860":"— Так вы типа геи?\n— Саша гей, а я просто не против.","anr-72802":"Натурал — это гей нетрадиционной ориентации.","anr-72186":"Надпись на входе в гей—клуб:\n— Вход сзади.","anr-2986":"— Вчера выяснилось, что мой парень — гей.\n— Я обалдел, когда узнал.","anr-2922":"— А я бы в гей—клуб сходил, никогда не видел настоящих геев...\n— Что, всё одни пидарасы попадаются?","anr-21104":"— Я видел, как ты вчера из гей—клуба выходил.\n— Я—то выходил, а ты чего остался?","anr-73255":"— Наташа, нам нужно расстаться.\n— Но Почему?\n— Ты гей.","anr-76746":"— Как вы смотрите на отношения геев и лесбиянок?\n— В HD—качестве.","anr-24802":"Марь Иванна на уроке физики:\n— Вовочка, в принципе в твоей работе все верно, но Гей—Люссак это имя собственное, а не половая ориентация ученого...","anr-76782":"У каждого хирурга есть своё маленькое кладбище.\nУ каждого проктолога есть свой маленький гей—клуб."});
  for (const id of NEW_IDS.anr) addJoke(id, newTexts.get(id));
  state.updated_at = new Date().toISOString();
  writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");
  console.log(`[state] updated: +${added} records`);
  const NO_GIT = process.env.SKIP_GIT === "1" || process.env.SKIP_GIT === "true";
  if (!NO_GIT) {
    const git = (args) => execFileSync("git", args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" }).trim();
    git(["config", "user.name", "github-actions[bot]"]);
    git(["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
    git(["add", "state.json"]);
    if (git(["status", "--porcelain", "state.json"])) git(["commit", "-m", "chore: cleanup dups pass 4 (state)"]);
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
