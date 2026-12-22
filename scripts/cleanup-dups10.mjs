#!/usr/bin/env node
// One-off maintenance (22.12.2026, pass 10): #342.2 (Chapaev/Petka/Furmanov
// Civil War joke) is replaced via editMessageText. The spoiler flag and the
// digest item count are unchanged. New id/text is recorded in state.json.
const TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
if (!TOKEN || !CHAT_ID) { console.error("[error] TELEGRAM_TOKEN and TELEGRAM_CHAT_ID must be set"); process.exit(1); }
const PLAN = {
  "photos": [],
  "texts": [
    {
      "id": 342,
      "ids": [
        "anr-16709"
      ],
      "html": "<b>Топ-3 шутки</b>\n\n1. Идет съемка программы \"Такси\" для канала ТНТ. Ведущий едет по дороге.\nВидит - стоят три ярковыраженных пидораса в обтягивающих шмотках, и\nголосуют. Ведущий тормозит - педики садятся, играет музыка, и ведущий\nкак обычно начинает говорить:\n- Здравствуйте, вы попали...\n- Не, мужик, ЭТО ТЫ ПОПАЛ&#33; :-)\n\n2. — Здравствуйте! Я бы хотел назвать сына Сергеем.\n— Извините, но это имя уже занято, попробуйте другое. Свободны, например, Сергей2050, Сергей, Сер—Гей или Сергей—19.\n\n3. - Холмс, что вы скажете об этом джентльмене по его внешности?\n- Мне жаль смущать вас, Ватсон, но он пассивный гомосексуалист.\n- Как же вы это определили?\n- Ватсон, у него ширинка сзади.\n- Но Холмс, ведь этот человек стоит к нам лицом.\n- Это элементарно. Я стою к вам лицом, Ватсон, но вы легко можете\nопределить, что у меня ширинка тоже сзади - ведь спереди-то ее нет.\n\n#гейанекдоты #гейюмор #геймемы"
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
            const NEW_IDS = {"all":["anr-16709"]};
  const newTexts = {
  "anr-16709": "— Здравствуйте! Я бы хотел назвать сына Сергеем.\n— Извините, но это имя уже занято, попробуйте другое. Свободны, например, Сергей2050, Сергей, Сер—Гей или Сергей—19."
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
    if (git(["status", "--porcelain", "state.json"])) git(["commit", "-m", "chore: cleanup dups pass 10 (state)"]);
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
