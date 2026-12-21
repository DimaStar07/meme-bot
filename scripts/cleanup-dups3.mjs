#!/usr/bin/env node
// One-off maintenance (21.12.2026, pass 3): the three cards placed into #102,
// #160 and #165 in pass 2 were immediately posted as a digest (#318), so they
// are duplicates again. Replace those three pictures with cards that were never
// in the channel, keep the spoiler captions, and record them in state.json.
const TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
if (!TOKEN || !CHAT_ID) { console.error("[error] TELEGRAM_TOKEN and TELEGRAM_CHAT_ID must be set"); process.exit(1); }
const PLAN = {
  "photos": [
    {
      "id": 102,
      "cardId": "card-anr-72251",
      "caption": "#гейанекдоты #гейюмор #геймемы",
      "img": "data/memes/img/card-anr-72251.png",
      "text": "Мужики в бане. Вдруг у соседа—эстонца пенис возбудился сильно. Все в шоке:\n— Ты что, гей?!\n— Нет, эт—то от порно фильма с телками!\n— Но тут же нет телика!\n— Ну я фильм вчера смотрел....."
    },
    {
      "id": 160,
      "cardId": "card-anr-57935",
      "caption": "#гейанекдоты #гейюмор #геймемы\n\n<tg-spoiler>Любопытный пидор</tg-spoiler>",
      "img": "data/memes/img/card-anr-57935.png",
      "text": "Проходит гинеколог мимо путаны и говорит ей:\n— Привет, коллега.\n— Вы что, стали продавать себя геям?\n— Нет, просто мы с тобой с одного и того же места кормимся."
    },
    {
      "id": 165,
      "cardId": "card-vsa-19580",
      "caption": "#гейанекдоты #гейюмор #геймемы\n\n<tg-spoiler>Любопытный пидор</tg-spoiler>",
      "img": "data/memes/img/card-vsa-19580.png",
      "text": "Добрыня Никитич въехал на своём верном коне в ущелье.\n— Э-ге-гей! — проорал Добрыня.\n— …гей! …гей! …гей! — ответило эхо.\n— Содомиты окрест! Надо быть осторожнее! — догадался Добрыня Никитич."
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
const normalizeKey = (text) => String(text || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const canonText = (text) => String(text || "").toLowerCase().replace(/ё/g, "е").replace(/©[^\n]*/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const textHash = (text) => createHash("sha256").update(normalizeKey(text)).digest("hex").slice(0, 24);

async function editMedia(item) {
  const bytes = await readFile(join(ROOT, item.img));
  const type = /\.png$/i.test(item.img) ? "image/png" : /\.webp$/i.test(item.img) ? "image/webp" : "image/jpeg";
  for (let attempt = 1; attempt <= 6; attempt++) {
    const form = new FormData();
    form.set("chat_id", String(CHAT_ID));
    form.set("message_id", String(item.id));
    form.set("media", JSON.stringify({ type: "photo", media: "attach://photo", caption: item.caption, parse_mode: "HTML" }));
    form.set("photo", new Blob([bytes], { type }), item.img.split("/").pop());
    const res = await fetch(`https://api.telegram.org/bot${TOKEN}/editMessageMedia`, { method: "POST", body: form, signal: AbortSignal.timeout(60000) });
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

let okCount = 0, failed = 0;
for (const item of PLAN.photos) {
  const r = await editMedia(item);
  if (r.ok) { okCount++; console.log(`[ok] media #${item.id} <- ${item.cardId}`); }
  else if (/message is not modified/i.test(r.desc)) { okCount++; console.log(`[skip] media #${item.id} not modified`); }
  else { failed++; console.log(`[err] media #${item.id}: ${r.status} ${r.desc}`); }
  await sleep(3200);
}
console.log(`[done] media ok=${okCount} failed=${failed}`);
if (failed) process.exit(1);

const statePath = join(ROOT, "state.json");
if (existsSync(statePath)) {
  const state = JSON.parse(readFileSync(statePath, "utf8").replace(/^\uFEFF/, ""));
  const pubMem = new Set((state.published_meme_ids || []).map(String));
  const hashes = new Set((state.sent_hashes || []).map(String));
  const canonSet = new Set((state.sent_texts || []).map(canonText));
  let added = 0;
  for (const p of PLAN.photos) {
    if (!pubMem.has(p.cardId)) { state.published_meme_ids.push(p.cardId); pubMem.add(p.cardId); added++; }
    const h = textHash(p.text);
    if (!hashes.has(h)) { (state.sent_hashes = state.sent_hashes || []).push(h); hashes.add(h); added++; }
    if (!canonSet.has(canonText(p.text))) { (state.sent_texts = state.sent_texts || []).push(p.text); canonSet.add(canonText(p.text)); added++; }
  }
  state.updated_at = new Date().toISOString();
  writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");
  console.log(`[state] updated: +${added} records`);
  const NO_GIT = process.env.SKIP_GIT === "1" || process.env.SKIP_GIT === "true";
  if (!NO_GIT) {
    const git = (args) => execFileSync("git", args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" }).trim();
    git(["config", "user.name", "github-actions[bot]"]);
    git(["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
    git(["add", "state.json"]);
    if (git(["status", "--porcelain", "state.json"])) git(["commit", "-m", "chore: cleanup dups pass 3 (state)"]);
    let pushed = false;
    for (let i = 1; i <= 5; i++) {
      try { git(["pull", "--rebase", "--autostash"]); git(["push"]); pushed = true; break; }
      catch (err) { console.log(`[warn] push attempt ${i}/5 failed: ${err.message}`); await sleep(5000); }
    }
    if (!pushed) { console.log("[error] could not push state.json"); process.exit(1); }
    console.log("[state] pushed");
  }
}
