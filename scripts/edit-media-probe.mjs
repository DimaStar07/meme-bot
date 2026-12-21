#!/usr/bin/env node
// Probe: can the bot replace the picture of an old (>48h) photo post?
// Usage: node scripts/edit-media-probe.mjs <message_id> <relative image path> [caption]
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const token = process.env.TELEGRAM_TOKEN;
const chatId = process.env.TELEGRAM_CHAT_ID;
const id = Number(process.argv[2]);
const imgRel = process.argv[3];
const caption = process.argv[4] || "";
if (!token || !chatId) { console.error("[error] TELEGRAM_TOKEN and TELEGRAM_CHAT_ID must be set"); process.exit(1); }
if (!id || !imgRel) { console.error("usage: edit-media-probe.mjs <message_id> <image path> [caption]"); process.exit(1); }
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bytes = await readFile(join(root, imgRel));
const type = /\.png$/i.test(imgRel) ? "image/png" : /\.webp$/i.test(imgRel) ? "image/webp" : "image/jpeg";
const form = new FormData();
form.set("chat_id", String(chatId));
form.set("message_id", String(id));
form.set("media", JSON.stringify({
  type: "photo",
  media: "attach://photo",
  ...(caption ? { caption, parse_mode: "HTML" } : {}),
}));
form.set("photo", new Blob([bytes], { type }), imgRel.split("/").pop());
const res = await fetch(`https://api.telegram.org/bot${token}/editMessageMedia`, { method: "POST", body: form, signal: AbortSignal.timeout(60000) });
const data = await res.json().catch(() => null);
console.log("HTTP", res.status, JSON.stringify(data).slice(0, 500));
if (!res.ok || !data?.ok) process.exit(1);
