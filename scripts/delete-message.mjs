#!/usr/bin/env node
// Maintenance for channel messages: delete, edit, or peek (read the public page).
// Usage (locally): node scripts/delete-message.mjs <id> [delete|edit|peek] [new text]
// Usage (Actions): manual dispatch of cleanup.yml.
const token = process.env.TELEGRAM_TOKEN;
const chatId = process.env.TELEGRAM_CHAT_ID;
const messageId = process.argv[2] || process.env.MESSAGE_ID;
const mode = process.argv[3] || process.env.MODE || "delete";
const text = process.argv[4] || process.env.NEW_TEXT || "";

// peek works without Telegram credentials: it reads the public preview page,
// which is the same thing a subscriber sees (and the only way to verify what
// actually landed in the channel — the Bot API cannot read messages back).
if (mode === "peek") {
  const url = `https://t.me/s/${String(chatId || "@ironichny_los").replace(/^@/, "")}`;
  const html = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } }).then((r) => r.text());
  const posts = [...html.matchAll(/data-post="([^"]+)"[\s\S]*?<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/g)];
  if (posts.length === 0) {
    console.error(`[error] no posts parsed from ${url} (len ${html.length})`);
    process.exit(1);
  }
  for (const [, id, body] of posts) {
    const plain = body
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&laquo;/g, "«")
      .replace(/&raquo;/g, "»")
      .replace(/&amp;/g, "&");
    console.log(`=== ${id} ===`);
    console.log(plain.trim());
    console.log("");
  }
  process.exit(0);
}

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
