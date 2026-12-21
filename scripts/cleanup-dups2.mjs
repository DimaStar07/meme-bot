#!/usr/bin/env node
// One-off maintenance (21.12.2026, pass 2): remove the last duplicates that
// could not be deleted (>48h old). Old photo cards are replaced with fresh
// cards via editMessageMedia (works on old posts), generated text posts are
// rewritten with real archive jokes via editMessageText. Finally, the newly
// used jokes/cards are recorded in state.json so the bot cannot post them
// again.
//
// PLAN below is generated from the archive (scripts/cleanup-dups2-gen on the
// dev machine); every item was checked: gay, non-political, not a repeat of
// anything already in the channel.
const TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
if (!TOKEN || !CHAT_ID) { console.error("[error] TELEGRAM_TOKEN and TELEGRAM_CHAT_ID must be set"); process.exit(1); }
const PLAN = {
  "photos": [
    {
      "id": 102,
      "cardId": "card-vsa-72805",
      "img": "data/memes/img/card-vsa-72805.png",
      "text": "Старушка в автобусе:\n— Явно гей сидит. Модный, хорошо пахнет, в очечках, весь из себя…\n— Садитесь, бабуся.\n— Ну точно, гей. Нормальный мужик сроду бы место не уступил.",
      "caption": "#гейанекдоты #гейюмор #геймемы"
    },
    {
      "id": 160,
      "cardId": "card-vsa-72113",
      "img": "data/memes/img/card-vsa-72113.png",
      "text": "Девушки:\n— Мой парень сделал мне предложение два дня назад, я вся на таких эмоциях!\n— Два дня и ты мне ничего до сих пор не сказала?! Мне нужно переосмыслить нашу дружбу…\nПарни:\n— Бро, я год назад женился, забыл тебе сказать…\n— Ну поздравляю, чувак, а то я уже начал думать, что ты гей!",
      "caption": "#гейанекдоты #гейюмор #геймемы\n\n<tg-spoiler>Любопытный пидор</tg-spoiler>"
    },
    {
      "id": 165,
      "cardId": "card-vsa-70128",
      "img": "data/memes/img/card-vsa-70128.png",
      "text": "Разговор двух мужчин.\n— Я понял, что девушек никто за человека не считает.\n— Что за чушь? Докажи!\n— Смотри, завтра я со своим молодым человеком иду в театр.\n— Ты что, гей? У тебя же девушка есть!\n— Ну вот…",
      "caption": "#гейанекдоты #гейюмор #геймемы\n\n<tg-spoiler>Любопытный пидор</tg-spoiler>"
    },
    {
      "id": 168,
      "cardId": "card-vsa-66144",
      "img": "data/memes/img/card-vsa-66144.png",
      "text": "— Бэрримор, какие последние новости в Лондоне?\n— Cэр Джонс объявил, что он – гей, сэр.\n— Ну это – не новость, он всегда был пидорасом.",
      "caption": "#гейанекдоты #гейюмор #геймемы\n\n<tg-spoiler>Любопытный пидор</tg-spoiler>"
    },
    {
      "id": 176,
      "cardId": "card-vsa-68006",
      "img": "data/memes/img/card-vsa-68006.png",
      "text": "— Знакомьтесь: это Тарас, он известный актёр и пидорас.\n— Я не пидорас!!!\n— О, какая игра!",
      "caption": "#гейанекдоты #гейюмор #геймемы\n\n<tg-spoiler>Любопытный пидор</tg-spoiler>"
    },
    {
      "id": 185,
      "cardId": "card-vsa-9668",
      "img": "data/memes/img/card-vsa-9668.png",
      "text": "Приходит дама регистрировать автомобиль и просит выдать розовые номера.\n— Зачем?\n— Я лесбиянка.\n— Розовых номеров не бывает.\n— Всем пидорасам голубые выдали, а для нас нет!\nПетрович",
      "caption": "#гейанекдоты #гейюмор #геймемы\n\n<tg-spoiler>Любопытный пидор</tg-spoiler>"
    },
    {
      "id": 191,
      "cardId": "card-vsa-22413",
      "img": "data/memes/img/card-vsa-22413.png",
      "text": "В бане мужик, гомосексуального вида говорит парню:\n— Солдатик, у тебя мыло упало!\nПарень, с опаской оглядываясь:\n— Не-е-е-е, я без мыла.\nМужик:\n— Ну, без мыла, так без мыла…",
      "caption": "#гейанекдоты #гейюмор #геймемы\n\n<tg-spoiler>Любопытный пидор</tg-spoiler>"
    },
    {
      "id": 197,
      "cardId": "card-vsa-49392",
      "img": "data/memes/img/card-vsa-49392.png",
      "text": "— А я борец против однополых браков!\n— Виталик, так у тебя даже девушки нет.\n— Да я с ними голыми руками борюсь…",
      "caption": "#гейанекдоты #гейюмор #геймемы\n\n<tg-spoiler>Любопытный пидор</tg-spoiler>"
    },
    {
      "id": 203,
      "cardId": "card-anr-74607",
      "img": "data/memes/img/card-anr-74607.png",
      "text": "Доктор, я — гей.\n— Вы, что — артист?\n— Нет.\n— Может, вы —художник?\n— Нет.\n— Вы, что — деятель культуры?\n— Я — слесарь.\n— Так, вы батенька — педераст.",
      "caption": "#гейанекдоты #гейюмор #геймемы\n\n<tg-spoiler>Любопытный пидор</tg-spoiler>"
    },
    {
      "id": 209,
      "cardId": "card-anr-73385",
      "img": "data/memes/img/card-anr-73385.png",
      "text": "Учитель:\n— Придумайте, дети, предложение, а мы поставим его в повелительном наклонении.\nГриша:\n— Волы тянут воз.\nУчитель:\n— Ну, Федя, как это предложение будет звучать в повелительном наклонении?\n— Гей! Цабе!",
      "caption": "#гейанекдоты #гейюмор #геймемы\n\n<tg-spoiler>Любопытный пидор</tg-spoiler>"
    },
    {
      "id": 215,
      "cardId": "card-anr-63701",
      "img": "data/memes/img/card-anr-63701.png",
      "text": "— Наш шеф сказал, что лучший подарок на 23 февраля — \"гей для битья\".\n— Так и сказал ?!!!\n— Ну, с дикцией у него не очень. Понятно, что он про гель.\n— Теперь—то я понял, а сначала про \"50 оттенков голубого\" подумалось...",
      "caption": "#гейанекдоты #гейюмор #геймемы\n\n<tg-spoiler>Любопытный пидор</tg-spoiler>"
    },
    {
      "id": 221,
      "cardId": "card-615931",
      "img": "data/memes/img/card-615931.png",
      "text": "Гей к гею пришёл в гости:\n- Хочешь поставлю фильм ужасов?\n- Какой?\n- \"Бабник\".",
      "caption": "#гейанекдоты #гейюмор #геймемы\n\n<tg-spoiler>Любопытный пидор</tg-spoiler>"
    }
  ],
  "texts": [
    {
      "id": 12,
      "ids": [
        "anr-845604",
        "anr-179051",
        "anr-812044"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. - Прикинь, брателло, я за новый мобильник почти тонну капусты отвесил, а там даже наушники воткнуть некуда. И какой только пидор мог такое выдумать?\n- Известно какой - Тим Кук.\n\n2. Поссорились две лесбиянки. Одна обиделась и уходит, а другая плачет и\nговорит:\n- Подожди, на что ты меня бросаешь?\n- На х%й, на х%й!\n\n3. - Я родился в культурной семье, и с детства был окружен художниками, скульпторами, музыкантами, танцорами, писателями...\n- Ты так говоришь, словно оправдываешься - \"почему я стал гомосексуалистом\"...\n\n#гейанекдоты #гейюмор #геймемы",
      "jokes": [
        {
          "id": "anr-845604",
          "text": "- Прикинь, брателло, я за новый мобильник почти тонну капусты отвесил, а там даже наушники воткнуть некуда. И какой только пидор мог такое выдумать?\n- Известно какой - Тим Кук."
        },
        {
          "id": "anr-179051",
          "text": "Поссорились две лесбиянки. Одна обиделась и уходит, а другая плачет и\nговорит:\n- Подожди, на что ты меня бросаешь?\n- На х%й, на х%й!"
        },
        {
          "id": "anr-812044",
          "text": "- Я родился в культурной семье, и с детства был окружен художниками, скульпторами, музыкантами, танцорами, писателями...\n- Ты так говоришь, словно оправдываешься - \"почему я стал гомосексуалистом\"..."
        }
      ]
    },
    {
      "id": 166,
      "ids": [
        "vsa-68177",
        "vsa-21516",
        "anr-143167"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. — Господин Перумов, почему в ваших книгах пропаганда гомосексуализма?\n— У меня нет пропаганды гомосексуализма!!!\n— Да? А как же фраза: «Прими конец как подобает мужчине»?\n\n2. — Вы подготовили что-нибудь на сегодня?\n— У меня дефекты воспитания и однополый брак.\n— Ну, это понятно. А доклад у вас есть?\n\n3. Журналист ведет беседу с Филиппом Киркоровым:\n– Скажите, а правда, что вы – гомосексуалист?\n– Ну, в некотором роде...\n– Активный или пассивный?\n– Нейтральный!\n– А как это?\n– Ну, я никого не трахаю, и меня ничего не е$%т!\n\n#гейанекдоты #гейюмор #геймемы",
      "jokes": [
        {
          "id": "vsa-68177",
          "text": "— Господин Перумов, почему в ваших книгах пропаганда гомосексуализма?\n— У меня нет пропаганды гомосексуализма!!!\n— Да? А как же фраза: «Прими конец как подобает мужчине»?"
        },
        {
          "id": "vsa-21516",
          "text": "— Вы подготовили что-нибудь на сегодня?\n— У меня дефекты воспитания и однополый брак.\n— Ну, это понятно. А доклад у вас есть?"
        },
        {
          "id": "anr-143167",
          "text": "Журналист ведет беседу с Филиппом Киркоровым:\n– Скажите, а правда, что вы – гомосексуалист?\n– Ну, в некотором роде...\n– Активный или пассивный?\n– Нейтральный!\n– А как это?\n– Ну, я никого не трахаю, и меня ничего не е$%т!"
        }
      ]
    },
    {
      "id": 167,
      "ids": [
        "anr-453813"
      ],
      "html": "Мужик с ужасным грохотом устанавливает в своей квартире железную дверь.\nИз соседней квартиры выходит девица и спрашивает:\n- Здравствуйте, а вы не гомосексуалист?\n- ???\n- Потому что только законченные пидарасы ежедневно в течение двух\nмесяцев ремонтируют двухкомнатную квартиру...\n\n#гейанекдоты #гейюмор",
      "jokes": [
        {
          "id": "anr-453813",
          "text": "Мужик с ужасным грохотом устанавливает в своей квартире железную дверь.\nИз соседней квартиры выходит девица и спрашивает:\n- Здравствуйте, а вы не гомосексуалист?\n- ???\n- Потому что только законченные пидарасы ежедневно в течение двух\nмесяцев ремонтируют двухкомнатную квартиру..."
        }
      ]
    },
    {
      "id": 171,
      "ids": [
        "anr--10053247",
        "anr-166052",
        "anr-15007"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. - Наиболее почитаемый гомосексуалистами религиозный праздник - Пасха.\n- Почему?\n- В этот день принято яйцами стукаться...\n\n2. Встречаются два гомика. Один другому:\n- Знаешь, а Витька-то, оказывается, импотент...\n- А кто говорит?\n- Да злые языки...\n\n3. Договорился грузин с пассивным голубым.\nТолько засадил ему, а голубой:\n- Ой!\n- Что такое, дарагой?\n- Сердечко екнуло!\n- Э-э, сэрдечко мы уже прошли, ты шляпу держи...\n\n#гейанекдоты #гейюмор #геймемы",
      "jokes": [
        {
          "id": "anr--10053247",
          "text": "- Наиболее почитаемый гомосексуалистами религиозный праздник - Пасха.\n- Почему?\n- В этот день принято яйцами стукаться..."
        },
        {
          "id": "anr-166052",
          "text": "Встречаются два гомика. Один другому:\n- Знаешь, а Витька-то, оказывается, импотент...\n- А кто говорит?\n- Да злые языки..."
        },
        {
          "id": "anr-15007",
          "text": "Договорился грузин с пассивным голубым.\nТолько засадил ему, а голубой:\n- Ой!\n- Что такое, дарагой?\n- Сердечко екнуло!\n- Э-э, сэрдечко мы уже прошли, ты шляпу держи..."
        }
      ]
    },
    {
      "id": 172,
      "ids": [
        "anr-450954"
      ],
      "html": "В зоопарке девушка и смотритель:\n- Скажите, а почему эта самка гориллы на меня так смотрит?\n- Она у нас лесбиянка.\n- Да, но я не лесбиянка.\n- (открывая соседний вольер) Ну вот и чудненько, а вот самец у нас\nизголодавшийся гетеросексуал.\n\n#гейанекдоты #гейюмор",
      "jokes": [
        {
          "id": "anr-450954",
          "text": "В зоопарке девушка и смотритель:\n- Скажите, а почему эта самка гориллы на меня так смотрит?\n- Она у нас лесбиянка.\n- Да, но я не лесбиянка.\n- (открывая соседний вольер) Ну вот и чудненько, а вот самец у нас\nизголодавшийся гетеросексуал."
        }
      ]
    },
    {
      "id": 174,
      "ids": [
        "anr-653127",
        "anr-1440455",
        "anr-904126"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. Лесбиянка подружкам:\n- Это ужасно, я всё-таки мужчина...\n- ?!?\n- Мне опять нравятся глупые барышни с большими сиськами!\n\n2. - Втайне от своего партнера я сходил в стриптиз-бар. Стриптизеры были супер, даже официанты - и те горячие.\n- Вася, ты что, гей???\n- Нет, я просто против феминитивов.\n\n3. - А что такое политкорректность?\n- Это - когда вы не хотите задеть чьих-то чувст и высказываетесь непрямо. Ну, например, вместо того чтобы сказать \"Мой начальник - пидор\", вы говорите \"У моего начальника наверняка есть бойфренд\".\n\n#гейанекдоты #гейюмор #геймемы",
      "jokes": [
        {
          "id": "anr-653127",
          "text": "Лесбиянка подружкам:\n- Это ужасно, я всё-таки мужчина...\n- ?!?\n- Мне опять нравятся глупые барышни с большими сиськами!"
        },
        {
          "id": "anr-1440455",
          "text": "- Втайне от своего партнера я сходил в стриптиз-бар. Стриптизеры были супер, даже официанты - и те горячие.\n- Вася, ты что, гей???\n- Нет, я просто против феминитивов."
        },
        {
          "id": "anr-904126",
          "text": "- А что такое политкорректность?\n- Это - когда вы не хотите задеть чьих-то чувст и высказываетесь непрямо. Ну, например, вместо того чтобы сказать \"Мой начальник - пидор\", вы говорите \"У моего начальника наверняка есть бойфренд\"."
        }
      ]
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

// Trim + normalise: same as bot.mjs normalizeKey/canonText/textHash (kept
// local so the script has no runtime import of bot.mjs).
function normalizeKey(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
function canonText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/©[^\n]*/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
function textHash(text) {
  return createHash("sha256").update(normalizeKey(text)).digest("hex").slice(0, 24);
}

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
  for (let attempt = 1; attempt <= 5; attempt++) {
    const r = await callJson(method, payload);
    if (r.ok) return r;
    const m = /retry after (\d+)/i.exec(r.desc);
    const wait = (r.retryAfter ?? (m ? Number(m[1]) : 0)) * 1000;
    if (r.status === 429 && wait > 0 && attempt < 5) {
      console.log(`[wait] ${method} ${payload.message_id}: 429, retry after ${Math.round(wait / 1000)}s (attempt ${attempt})`);
      await sleep(wait + 1500);
      continue;
    }
    return r;
  }
}

async function editMedia(item) {
  const bytes = await readFile(join(ROOT, item.img));
  const type = /\.png$/i.test(item.img) ? "image/png" : /\.webp$/i.test(item.img) ? "image/webp" : "image/jpeg";
  for (let attempt = 1; attempt <= 5; attempt++) {
    const form = new FormData();
    form.set("chat_id", String(chatId));
    form.set("message_id", String(item.id));
    form.set("media", JSON.stringify({
      type: "photo",
      media: "attach://photo",
      ...(item.caption ? { caption: item.caption, parse_mode: "HTML" } : {}),
    }));
    form.set("photo", new Blob([bytes], { type }), item.img.split("/").pop());
    const res = await fetch(`https://api.telegram.org/bot${token}/editMessageMedia`, { method: "POST", body: form, signal: AbortSignal.timeout(60000) });
    const data = await res.json().catch(() => null);
    const r = { ok: res.ok && !!data?.ok, status: res.status, desc: data?.description || "", retryAfter: data?.parameters?.retry_after ?? null };
    if (r.ok) return r;
    const m = /retry after (\d+)/i.exec(r.desc);
    const wait = (r.retryAfter ?? (m ? Number(m[1]) : 0)) * 1000;
    if (r.status === 429 && wait > 0 && attempt < 5) {
      console.log(`[wait] editMessageMedia ${item.id}: 429, retry after ${Math.round(wait / 1000)}s (attempt ${attempt})`);
      await sleep(wait + 1500);
      continue;
    }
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

// ---- state.json: record every new joke/card as already published -------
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
  for (const p of PLAN.photos) {
    if (!pubMem.has(p.cardId)) { state.published_meme_ids.push(p.cardId); pubMem.add(p.cardId); added++; }
    const h = textHash(p.text);
    if (!hashes.has(h)) { (state.sent_hashes = state.sent_hashes || []).push(h); hashes.add(h); added++; }
    if (!canonSet.has(canonText(p.text))) { (state.sent_texts = state.sent_texts || []).push(p.text); canonSet.add(canonText(p.text)); added++; }
  }
  for (const t of PLAN.texts) {
    for (const j of t.jokes) {
      if (!pubIds.has(String(j.id))) { state.published_ids.push(String(j.id)); pubIds.add(String(j.id)); added++; }
      const h = textHash(j.text);
      if (!hashes.has(h)) { (state.sent_hashes = state.sent_hashes || []).push(h); hashes.add(h); added++; }
      if (!canonSet.has(canonText(j.text))) { (state.sent_texts = state.sent_texts || []).push(j.text); canonSet.add(canonText(j.text)); added++; }
    }
  }
  state.updated_at = new Date().toISOString();
  writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");
  console.log(`[state] updated: +${added} records`);
  // commit and push state.json (same protocol as scripts/post.mjs)
  const NO_GIT = process.env.SKIP_GIT === "1" || process.env.SKIP_GIT === "true";
  if (!NO_GIT) {
    const git = (args) => execFileSync("git", args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" }).trim();
    try {
      git(["config", "user.name", "github-actions[bot]"]);
      git(["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
      git(["add", "state.json"]);
      if (git(["status", "--porcelain", "state.json"])) git(["commit", "-m", "chore: cleanup dups pass 2 (state)"]);
      let pushed = false;
      for (let i = 1; i <= 4; i++) {
        try { git(["pull", "--rebase", "--autostash"]); git(["push"]); pushed = true; break; }
        catch (err) { console.log(`[warn] push attempt ${i}/4 failed: ${err.message}`); await sleep(5000); }
      }
      if (!pushed) { console.log("[error] could not push state.json"); process.exit(1); }
      console.log("[state] pushed");
    } catch (err) {
      console.log(`[error] git failed: ${err.message}`);
      process.exit(1);
    }
  }
} else {
  console.log("[warn] state.json not found, skipping state update");
}
