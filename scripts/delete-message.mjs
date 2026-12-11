#!/usr/bin/env node
// One-off maintenance for channel messages: delete or edit by id.
// Usage (locally): node scripts/delete-message.mjs <message_id> [delete|edit] [new text]
// Usage (Actions): manual dispatch of cleanup.yml.
const token = process.env.TELEGRAM_TOKEN;
const chatId = process.env.TELEGRAM_CHAT_ID;
const messageId = process.argv[2] || process.env.MESSAGE_ID;
const mode = process.argv[3] || process.env.MODE || "delete";
const text = process.argv[4] || process.env.NEW_TEXT || "";

if (!token || !chatId) {
  console.error("[error] TELEGRAM_TOKEN and TELEGRAM_CHAT_ID must be set");
  process.exit(1);
}
if (!messageId || !/^\d+$/.test(messageId)) {
  console.error(`[error] message id must be numeric (got ${JSON.stringify(messageId)})`);
  process.exit(1);
}

const method = mode === "edit" ? "editMessageText" : "deleteMessage";
const payload = { chat_id: chatId, message_id: Number(messageId) };
if (mode === "edit") {
  if (!text.trim()) {
    console.error("[error] edit mode needs a non-empty new text");
    process.exit(1);
  }
  payload.text = text;
  payload.parse_mode = "HTML";
  payload.disable_web_page_preview = true;
}

const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(payload),
  signal: AbortSignal.timeout(20000),
});
const data = await res.json().catch(() => null);
if (!res.ok || !data?.ok) {
  console.error(`[error] ${method} failed: HTTP ${res.status} ${data?.description || ""}`.trim());
  process.exit(1);
}
console.log(`[ok] message ${messageId} ${mode === "edit" ? "edited" : "deleted"}`);
