#!/usr/bin/env node
// Channel administration through the Bot API.
// Runs in Actions because api.telegram.org is blocked from the local machine.
//
// Actions (env ACTION):
//   info        -> getChat + getChatMemberCount, print as JSON
//   description -> setChatDescription (TEXT)
//   title       -> setChatTitle (TEXT)
//   pin         -> pinChatMessage (MESSAGE_ID, silent by default)
//   unpin       -> unpinChatMessage (MESSAGE_ID)
//   send        -> sendMessage (TEXT, HTML) — used for the pinned "about" post
//   commands    -> getMyCommands / setMyCommands
//   stats       -> getChatMemberCount + basic counters, JSON
//   showcase    -> post brand/pinned.md and pin it (scripts/showcase.mjs)
//   meme        -> send the best unused-in-test approved meme (sendPhoto probe)
const token = process.env.TELEGRAM_TOKEN;
const chatId = process.env.TELEGRAM_CHAT_ID;
const action = (process.env.ACTION || "info").toLowerCase();
const text = process.env.TEXT || "";
const messageId = process.env.MESSAGE_ID || "";

if (!token) {
  console.error("[error] TELEGRAM_TOKEN is not set");
  process.exit(1);
}

async function call(method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload || {}),
    signal: AbortSignal.timeout(25000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(`${method} failed: HTTP ${res.status} ${data?.description || ""}`.trim());
  }
  return data.result;
}

(async () => {
  switch (action) {
    case "info": {
      const chat = await call("getChat", { chat_id: chatId });
      let count = null;
      try {
        count = await call("getChatMemberCount", { chat_id: chatId });
      } catch {}
      console.log(JSON.stringify({
        id: chat.id,
        title: chat.title,
        username: chat.username,
        description: chat.description || null,
        linked_chat_id: chat.linked_chat_id || null,
        pinned: chat.pinned_message ? chat.pinned_message.message_id : null,
        members: count,
      }, null, 2));
      break;
    }
    case "description": {
      await call("setChatDescription", { chat_id: chatId, description: text });
      console.log("[ok] description updated");
      break;
    }
    case "title": {
      await call("setChatTitle", { chat_id: chatId, title: text });
      console.log("[ok] title updated");
      break;
    }
    case "pin": {
      if (!messageId) throw new Error("MESSAGE_ID is required");
      await call("pinChatMessage", { chat_id: chatId, message_id: Number(messageId), disable_notification: true });
      console.log(`[ok] message ${messageId} pinned`);
      break;
    }
    case "unpin": {
      await call("unpinChatMessage", { chat_id: chatId, ...(messageId ? { message_id: Number(messageId) } : {}) });
      console.log("[ok] unpinned");
      break;
    }
    case "delete": {
      // Delete one message (probe: the test post sent by "send").
      if (!messageId) throw new Error("MESSAGE_ID is required");
      await call("deleteMessage", { chat_id: chatId, message_id: Number(messageId) });
      console.log(`[ok] message ${messageId} deleted`);
      break;
    }
    case "send": {
      if (!text.trim()) throw new Error("TEXT is required");
      const msg = await call("sendMessage", {
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      });
      console.log(`[ok] sent message ${msg.message_id}`);
      break;
    }
    case "commands": {
      const cmds = await call("getMyCommands", {});
      console.log(JSON.stringify(cmds, null, 2));
      break;
    }
    case "poll": {
      // A poll is the lowest-effort engagement format there is: one tap, no
      // typing, and Telegram shows the result immediately. Options are passed
      // as "A|B" in TEXT; a poll every few days keeps the feed from feeling
      // like a one-way broadcast.
      const parts = text.split("|").map((s) => s.trim()).filter(Boolean);
      if (parts.length < 2) throw new Error("TEXT must be 'question|option A|option B'");
      const [question, ...options] = parts;
      const msg = await call("sendPoll", {
        chat_id: chatId,
        question,
        options: options.map((o) => ({ text: o.slice(0, 100) })),
        // Channel chats reject non-anonymous polls (HTTP 400), so this cannot
        // be a setting: it is always anonymous in a broadcast channel.
        is_anonymous: true,
        allows_multiple_answers: false,
      });
      console.log(`[ok] poll sent as message ${msg.message_id}`);
      break;
    }
    case "stats": {
      let members = null;
      try {
        members = await call("getChatMemberCount", { chat_id: chatId });
      } catch {}
      console.log(JSON.stringify({ members, at: new Date().toISOString() }, null, 2));
      break;
    }
    case "showcase": {
      const { spawnSync } = await import("node:child_process");
      const r = spawnSync(process.execPath, ["scripts/showcase.mjs"], {
        stdio: "inherit",
        env: process.env,
      });
      if (r.status !== 0) throw new Error("showcase failed");
      break;
    }
    case "meme": {
      // Probe: proves the multipart sendPhoto path works. The meme is recorded
      // nowhere, so delete this post by hand if it goes out during a test.
      const { loadMemes, sendTelegram } = await import("./bot.mjs");
      const memes = loadMemes();
      if (memes.length === 0) throw new Error("no approved memes in data/memes/pool.json");
      const [m] = memes;
      const msg = await sendTelegram(token, chatId, { photo: m.img });
      console.log(`[ok] meme ${m.id} sent as message ${msg.message_id} (${m.votes} votes)`);
      break;
    }
    default:
      throw new Error(`unknown ACTION: ${action}`);
  }
})().catch((err) => {
  console.error("[error] " + err.message);
  process.exit(1);
});
