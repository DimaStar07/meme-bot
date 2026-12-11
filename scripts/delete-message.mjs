#!/usr/bin/env node
// One-off maintenance: delete a message from the channel by id.
// Usage (locally): TELEGRAM_TOKEN=... TELEGRAM_CHAT_ID=... node scripts/delete-message.mjs <message_id>
// Usage (Actions): manual dispatch of cleanup.yml with message_id input.
const token = process.env.TELEGRAM_TOKEN;
const chatId = process.env.TELEGRAM_CHAT_ID;
const messageId = process.argv[2] || process.env.MESSAGE_ID;

if (!token || !chatId) {
  console.error("[error] TELEGRAM_TOKEN and TELEGRAM_CHAT_ID must be set");
  process.exit(1);
}
if (!messageId || !/^\d+$/.test(messageId)) {
  console.error(`[error] message id must be numeric (got ${JSON.stringify(messageId)})`);
  process.exit(1);
}

const res = await fetch(`https://api.telegram.org/bot${token}/deleteMessage`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ chat_id: chatId, message_id: Number(messageId) }),
  signal: AbortSignal.timeout(20000),
});
const data = await res.json().catch(() => null);
if (!res.ok || !data?.ok) {
  console.error(`[error] deleteMessage failed: HTTP ${res.status} ${data?.description || ""}`.trim());
  process.exit(1);
}
console.log(`[ok] message ${messageId} deleted`);
