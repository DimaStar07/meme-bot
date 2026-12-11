#!/usr/bin/env node
// Set the channel photo via Bot API setChatPhoto.
// Usage (Actions): workflow_dispatch of set-avatar.yml.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const token = process.env.TELEGRAM_TOKEN;
const chatId = process.env.TELEGRAM_CHAT_ID;
const file = process.env.AVATAR_FILE || join(ROOT, "brand", "avatar-1024.png");

if (!token || !chatId) {
  console.error("[error] TELEGRAM_TOKEN and TELEGRAM_CHAT_ID must be set");
  process.exit(1);
}

const bytes = readFileSync(file);
console.log(`[info] avatar ${file}, ${bytes.length} bytes`);

const form = new FormData();
form.append("chat_id", chatId);
form.append("photo", new Blob([bytes], { type: "image/png" }), "avatar.png");

const res = await fetch(`https://api.telegram.org/bot${token}/setChatPhoto`, {
  method: "POST",
  body: form,
  signal: AbortSignal.timeout(60000),
});
const data = await res.json().catch(() => null);
if (!res.ok || !data?.ok) {
  console.error(`[error] setChatPhoto failed: HTTP ${res.status} ${data?.description || ""}`.trim());
  process.exit(1);
}
console.log("[ok] channel photo updated");
