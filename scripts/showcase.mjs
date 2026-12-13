/**
 * Post a pinned "showcase" message to the channel and pin it.
 * The text lives in brand/pinned.md so it can be edited without touching code.
 * Run via workflow channel-admin.yml (action=showcase).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const token = process.env.TELEGRAM_TOKEN;
const chatId = process.env.TELEGRAM_CHAT_ID;

if (!token || !chatId) {
  console.error("[error] TELEGRAM_TOKEN and TELEGRAM_CHAT_ID must be set");
  process.exit(1);
}

const text = readFileSync(join(here, "..", "brand", "pinned.md"), "utf8")
  .replace(/^\uFEFF/, "")
  .trim();
if (!text) {
  console.error("[error] brand/pinned.md is empty");
  process.exit(1);
}

async function call(method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(`${method} failed: HTTP ${res.status} ${data?.description || ""}`.trim());
  }
  return data.result;
}

(async () => {
  const msg = await call("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  });
  console.log(`[ok] showcase sent, message_id=${msg.message_id}`);

  // Unpin the previous showcase if there is one, so only one stays pinned.
  const chat = await call("getChat", { chat_id: chatId });
  if (chat.pinned_message && chat.pinned_message.message_id !== msg.message_id) {
    await call("unpinChatMessage", {
      chat_id: chatId,
      message_id: chat.pinned_message.message_id,
    }).catch(() => {});
    console.log(`[ok] previous pin ${chat.pinned_message.message_id} unpinned`);
  }

  await call("pinChatMessage", {
    chat_id: chatId,
    message_id: msg.message_id,
    disable_notification: true,
  });
  console.log(`[ok] message ${msg.message_id} pinned`);
})();
