#!/usr/bin/env node
// One-off maintenance (22.12.2026, pass 11): three Chapaev/Petka/Vasily Ivanovich
// jokes that were still live: #220 (меньшевики/трибунал), #285.2 (Анка/Петька),
// #291.2 (Василь Иваныч/Петька). Rewritten via editMessageText, same item
// count, same spoiler flag. New ids/texts are recorded in state.json.
const TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
if (!TOKEN || !CHAT_ID) { console.error("[error] TELEGRAM_TOKEN and TELEGRAM_CHAT_ID must be set"); process.exit(1); }
const PLAN = {
  "photos": [],
  "texts": [
    {
      "id": 220,
      "ids": [
        "267222"
      ],
      "html": "Под девизом \"уж лучше быть синими, чем голубыми\" бригада строителей\nпрошла мимо гей-клуба в рюмочную.\n\n#гейанекдоты #гейюмор"
    },
    {
      "id": 285,
      "ids": [
        "vsa-68868"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. - Вы знаете, Холмс, - сообщил доктор Ватсон, - инспектор\nЛестрейд из Скотланд-Ярда обозвал вас наркоманом.\n- Хорошо хоть не гомосексуалистом, - равнодушно отозвался\nХолмс, покуривая свою любимую трубку и глядя на огонь в камине.\n``А ведь, действите\n\n2. Старый гей говорит своему партнеру по бизнесу:\n— Исполнил наконец свою давнюю мечту — побывать в Виталии!\n\n3. Два гомосека стали свидетелями ужасной ссоры между супругом и супругой.\n— Вот смотри, — говорит один, — я же сказал тебе, что ничего доброго из этих смешанных браков не выйдет.\n\n#гейанекдоты #гейюмор #геймемы"
    },
    {
      "id": 291,
      "ids": [
        "56194"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. - Папа, папа, а кто такие педик, пидор и педофил?\n- Ну, сынок, педик - это у кого воши в голове, пидор - это\nгомосексуалист, а педофил, значит, тот, кто любит маленьких деток.\n- А... а ты папа, кто?\n- Я - гетеросексуал.\n- А мама?\n- ...? Мама тоже гетеросексуалка.\n- А я?\n- А ты, сынок, еще маленький&#33;\n\n2. Открылся новый гей-клуб: \"Задом наперед\"\n\n3. Гей не играет в футбол, гей не играет в хоккей.\nПотому что гей – это судья.\n\n#гейанекдоты #гейюмор #геймемы"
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
            const NEW_IDS = {"all":["56194","267222","vsa-68868"]};
  const newTexts = {
  "56194": "Открылся новый гей-клуб: \"Задом наперед\"",
  "267222": "Под девизом \"уж лучше быть синими, чем голубыми\" бригада строителей\nпрошла мимо гей-клуба в рюмочную.",
  "vsa-68868": "Старый гей говорит своему партнеру по бизнесу:\n— Исполнил наконец свою давнюю мечту — побывать в Виталии!"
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
    if (git(["status", "--porcelain", "state.json"])) git(["commit", "-m", "chore: cleanup dups pass 11 (state)"]);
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
