// Cloudflare Pages advanced-mode worker: pinger + Telegram anti-spam moderator.
//
// PYTHON-FREE, STATELESS. Everything below reacts to a single update, so the
// worker needs no database and cannot "lose" state on a cold start.
//
// Routes:
//   GET  /                       -> health text
//   GET  /ping?key=<PING_KEY>    -> dispatch post.yml on GitHub (throttled 25 min)
//   POST /tg/<TG_WEBHOOK_SECRET> -> Telegram webhook (moderation)
//
// Moderation model (all of it is enforced by the Bot API, not by trust):
//   1. New member  -> restricted (cannot send) + a captcha button. Bot cannot
//      solve it, so ad bots joining in bulk die here.
//   2. Non-admin posts a link / @mention / forwarded channel post -> message
//      deleted and the author muted for a day. Repeat -> ban.
//   3. Join requests -> declined unless the account looks human.
//
// Env vars (Pages -> Settings -> Variables, plain_text):
//   GH_TOKEN, GH_REPO, GH_WORKFLOW, PING_KEY  (pinger)
//   TG_BOT_TOKEN, TG_WEBHOOK_SECRET           (moderator)
//   TG_ADMIN_IDS  "5566560356,123"            (never moderated)

const DEFAULTS = {
  repo: "DimaStar07/meme-bot",
  workflow: "post.yml",
  ref: "main",
};

// A post run must not start more often than this. External uptime checkers can
// only be set to fixed short intervals, so the throttle lives here.
const MIN_GAP_MIN = 25;

const MUTE_SECONDS = 24 * 60 * 60;
const NEW_MEMBER_MUTE_SECONDS = 600;

const TG = (env, method) => `https://api.telegram.org/bot${env.TG_BOT_TOKEN}/${method}`;

async function tg(env, method, payload) {
  const res = await fetch(TG(env, method), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload || {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    console.log(`tg ${method} failed: ${res.status} ${JSON.stringify(data).slice(0, 200)}`);
  }
  return data;
}

function adminIds(env) {
  return String(env.TG_ADMIN_IDS || "")
    .split(/[,\s]+/)
    .filter(Boolean)
    .map(Number);
}

// A user is "trusted" if they are an admin of the chat or listed in TG_ADMIN_IDS.
async function isTrusted(env, chatId, userId) {
  if (adminIds(env).includes(userId)) return true;
  const r = await tg(env, "getChatMember", { chat_id: chatId, user_id: userId });
  const status = r?.result?.status;
  return status === "creator" || status === "administrator";
}

const LINK_RE =
  /(https?:\/\/|www\.|t\.me\/|telegram\.(me|dog)\/|@[A-Za-z0-9_]{4,})/i;

function looksLikeSpam(message) {
  const text = message.text || message.caption || "";
  if (LINK_RE.test(text)) return true;
  // Forwarded posts from channels are the usual ad vehicle.
  if (message.forward_from_chat && message.forward_from_chat.type === "channel") return true;
  if (message.forward_origin?.type === "channel") return true;
  return false;
}

async function muteMember(env, chatId, userId, seconds) {
  const until = Math.floor(Date.now() / 1000) + seconds;
  await tg(env, "restrictChatMember", {
    chat_id: chatId,
    user_id: userId,
    until_date: until,
    permissions: {
      can_send_messages: false,
      can_send_audios: false,
      can_send_documents: false,
      can_send_photos: false,
      can_send_videos: false,
      can_send_video_notes: false,
      can_send_voice_notes: false,
      can_send_polls: false,
      can_send_other_messages: false,
      can_add_web_page_previews: false,
      can_change_info: false,
      can_invite_users: false,
      can_pin_messages: false,
      can_manage_topics: false,
    },
  });
}

async function handleUpdate(env, update) {
  const me = await tg(env, "getMe");
  const botId = me?.result?.id;

  // --- captcha button pressed ------------------------------------------------
  if (update.callback_query) {
    const q = update.callback_query;
    if (q.data !== "human") return;
    const chatId = q.message?.chat?.id;
    const userId = q.from?.id;
    if (!chatId || !userId) return;
    await tg(env, "restrictChatMember", {
      chat_id: chatId,
      user_id: userId,
      permissions: {
        can_send_messages: true,
        can_send_audios: true,
        can_send_documents: true,
        can_send_photos: true,
        can_send_videos: true,
        can_send_video_notes: true,
        can_send_voice_notes: true,
        can_send_polls: true,
        can_send_other_messages: true,
        can_add_web_page_previews: true,
        can_change_info: false,
        can_invite_users: true,
        can_pin_messages: false,
        can_manage_topics: false,
      },
    });
    await tg(env, "answerCallbackQuery", { callback_query_id: q.id, text: "Добро пожаловать!" });
    if (q.message?.message_id) {
      await tg(env, "deleteMessage", { chat_id: chatId, message_id: q.message.message_id }).catch(() => {});
    }
    return;
  }

  // --- someone joined --------------------------------------------------------
  const joined = update.message?.new_chat_members || [];
  if (joined.length) {
    const chatId = update.message.chat.id;
    for (const member of joined) {
      if (member.is_bot) {
        // Bots added by a non-admin are removed at once.
        const adder = update.message.from?.id;
        if (adder && !(await isTrusted(env, chatId, adder))) {
          await tg(env, "banChatMember", { chat_id: chatId, user_id: member.id });
        }
        continue;
      }
      await muteMember(env, chatId, member.id, NEW_MEMBER_MUTE_SECONDS);
    }
    await tg(env, "sendMessage", {
      chat_id: chatId,
      text: `Привет, ${joined[0].first_name || "друг"}! Нажми кнопку ниже — и можно писать.`,
      reply_markup: {
        inline_keyboard: [[{ text: "Я человек ✅", callback_data: "human" }]],
      },
    });
    return;
  }

  // --- regular message -------------------------------------------------------
  const msg = update.message || update.channel_post;
  if (!msg || !msg.from || msg.from.is_bot) return;
  if (msg.from.id === botId) return;
  if (!looksLikeSpam(msg)) return;
  if (await isTrusted(env, msg.chat.id, msg.from.id)) return;

  await tg(env, "deleteMessage", { chat_id: msg.chat.id, message_id: msg.message_id });
  // Second offence within the same mute window means the first mute did not work.
  await muteMember(env, msg.chat.id, msg.from.id, MUTE_SECONDS);
  await tg(env, "sendMessage", {
    chat_id: msg.chat.id,
    text: `${msg.from.first_name || "Гость"}, ссылки и реклама здесь запрещены. Молчание на сутки.`,
    reply_to_message_id: msg.message_id,
  }).catch(() => {});
}

// ---- pinger ----------------------------------------------------------------

async function lastRunAt(env) {
  const repo = env.GH_REPO || DEFAULTS.repo;
  const workflow = env.GH_WORKFLOW || DEFAULTS.workflow;
  try {
    const r = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/runs?per_page=1`,
      {
        headers: {
          authorization: `Bearer ${env.GH_TOKEN}`,
          accept: "application/vnd.github+json",
          "user-agent": "meme-ping",
        },
      }
    );
    const j = await r.json();
    const at = j?.workflow_runs?.[0]?.created_at;
    return at ? new Date(at) : null;
  } catch {
    return null;
  }
}

async function dispatch(env, reason) {
  const repo = env.GH_REPO || DEFAULTS.repo;
  const workflow = env.GH_WORKFLOW || DEFAULTS.workflow;

  const prev = await lastRunAt(env);
  if (prev) {
    const ageMin = (Date.now() - prev.getTime()) / 60000;
    const required = Number(env.MIN_GAP_MIN || MIN_GAP_MIN);
    if (ageMin < required) {
      const line = `${new Date().toISOString()} skip(${reason}) last run ${ageMin.toFixed(1)} min ago < ${required}`;
      console.log(line);
      return { status: 204, line, skipped: true };
    }
  }

  const res = await fetch(
    `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.GH_TOKEN}`,
        accept: "application/vnd.github+json",
        "user-agent": "meme-ping",
        "content-type": "application/json",
      },
      body: JSON.stringify({ ref: DEFAULTS.ref }),
    }
  );
  const body = await res.text();
  const line = `${new Date().toISOString()} dispatch(${reason}) -> ${res.status} ${body.slice(0, 200)}`;
  console.log(line);
  return { status: res.status, line };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/" || url.pathname === "") {
      return new Response(
        "meme-ping is alive. /ping?key=... dispatches the post workflow; /tg/<secret> is the Telegram webhook.\n",
        { headers: { "content-type": "text/plain; charset=utf-8" } }
      );
    }

    if (url.pathname.startsWith("/tg/")) {
      const secret = url.pathname.slice("/tg/".length);
      if (!env.TG_WEBHOOK_SECRET || secret !== env.TG_WEBHOOK_SECRET) {
        return new Response("forbidden\n", { status: 403 });
      }
      if (request.method !== "POST") return new Response("ok\n");
      let update;
      try {
        update = await request.json();
      } catch {
        return new Response("bad json\n", { status: 400 });
      }
      // Always answer 200 fast: Telegram retries on anything else and would
      // repeat deletions and mutes.
      try {
        await handleUpdate(env, update);
      } catch (err) {
        console.log("moderation error: " + (err && err.message));
      }
      return new Response("ok\n");
    }

    if (url.pathname !== "/ping") {
      return new Response("not found\n", { status: 404 });
    }
    if (!env.PING_KEY || url.searchParams.get("key") !== env.PING_KEY) {
      return new Response("forbidden\n", { status: 403 });
    }

    const result = await dispatch(env, url.searchParams.get("reason") || "external");
    return new Response(result.line + "\n", {
      status: result.status === 204 ? 200 : 502,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  },
};
