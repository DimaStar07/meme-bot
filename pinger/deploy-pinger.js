#!/usr/bin/env node
// Deploy the pinger+moderator worker to Cloudflare Pages and wire the Telegram
// webhook to it.
//
// Usage:
//   GH_TOKEN=... TG_BOT_TOKEN=... TG_ADMIN_IDS=5566560356 node deploy-pinger.js
// Optional env: PING_KEY, TG_WEBHOOK_SECRET (generated if absent).
//
// Uses an account API token with Pages:Edit. Workers Scripts permission is not
// required: Pages accepts an advanced-mode worker through its deployments API.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const PROJECT = "meme-ping";
const CF = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "..", "..", "..", "secrets", "cloudflare.json"),
    "utf8"
  ).replace(/^\uFEFF/, "")
);
const ACC = CF.account_id;
const AUTH = { Authorization: "Bearer " + CF.api_token };
const API = `https://api.cloudflare.com/client/v4/accounts/${ACC}/pages/projects`;

const GH_TOKEN = process.env.GH_TOKEN || "";
const TG_BOT_TOKEN = process.env.TG_BOT_TOKEN || "";
const TG_ADMIN_IDS = process.env.TG_ADMIN_IDS || "";
const PING_KEY = process.env.PING_KEY || "meme-" + crypto.randomBytes(12).toString("hex");
const TG_WEBHOOK_SECRET =
  process.env.TG_WEBHOOK_SECRET || "wh-" + crypto.randomBytes(16).toString("hex");

if (!/^gh[pousr]_[A-Za-z0-9]{20,}$/.test(GH_TOKEN)) {
  console.error("[error] set GH_TOKEN to a GitHub PAT with Actions: write");
  process.exit(1);
}
if (!/^\d{6,12}:[A-Za-z0-9_-]{30,}$/.test(TG_BOT_TOKEN)) {
  console.error("[error] set TG_BOT_TOKEN to the Telegram bot token");
  process.exit(1);
}

async function api(url, init) {
  const r = await fetch(url, init);
  const j = await r.json().catch(() => null);
  return { status: r.status, ok: r.ok && !!(j && j.success), j };
}

async function ensureProject() {
  const list = await api(API, { headers: AUTH });
  if (!list.ok) throw new Error("cannot list Pages projects: " + JSON.stringify(list.j && list.j.errors));
  if ((list.j.result || []).some((p) => p.name === PROJECT)) return false;
  const r = await api(API, {
    method: "POST",
    headers: { ...AUTH, "Content-Type": "application/json" },
    body: JSON.stringify({ name: PROJECT, production_branch: "main" }),
  });
  if (!r.ok) throw new Error("cannot create project: " + JSON.stringify(r.j && r.j.errors));
  return true;
}

async function setVars() {
  const r = await api(`${API}/${PROJECT}`, {
    method: "PATCH",
    headers: { ...AUTH, "Content-Type": "application/json" },
    body: JSON.stringify({
      deployment_configs: {
        production: {
          env_vars: {
            GH_TOKEN: { type: "plain_text", value: GH_TOKEN },
            GH_REPO: { type: "plain_text", value: "DimaStar07/meme-bot" },
            GH_WORKFLOW: { type: "plain_text", value: "post.yml" },
            PING_KEY: { type: "plain_text", value: PING_KEY },
            TG_BOT_TOKEN: { type: "plain_text", value: TG_BOT_TOKEN },
            TG_WEBHOOK_SECRET: { type: "plain_text", value: TG_WEBHOOK_SECRET },
            TG_ADMIN_IDS: { type: "plain_text", value: TG_ADMIN_IDS },
          },
        },
      },
    }),
  });
  if (!r.ok) throw new Error("cannot set vars: " + JSON.stringify(r.j && r.j.errors));
}

async function deploy() {
  const code = fs.readFileSync(path.join(__dirname, "_worker.js"), "utf8");
  const B = "----meme" + Date.now();
  const manifest = JSON.stringify({ "_worker.js": { size: Buffer.byteLength(code) } });
  const body =
    `--${B}\r\nContent-Disposition: form-data; name="branch"\r\n\r\nmain\r\n` +
    `--${B}\r\nContent-Disposition: form-data; name="manifest"\r\nContent-Type: application/json\r\n\r\n${manifest}\r\n` +
    `--${B}\r\nContent-Disposition: form-data; name="_worker.js"; filename="_worker.js"\r\nContent-Type: application/javascript+module\r\n\r\n${code}\r\n` +
    `--${B}--\r\n`;
  const r = await api(`${API}/${PROJECT}/deployments`, {
    method: "POST",
    headers: { ...AUTH, "Content-Type": "multipart/form-data; boundary=" + B },
    body,
  });
  if (!r.ok) throw new Error("deploy failed: " + JSON.stringify(r.j && r.j.errors));
  return r.j.result.url;
}

async function setWebhook() {
  const url = `https://${PROJECT}.pages.dev/tg/${TG_WEBHOOK_SECRET}`;
  const res = await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/setWebhook`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      url,
      allowed_updates: ["message", "callback_query", "chat_join_request", "chat_member"],
      drop_pending_updates: true,
    }),
  });
  const data = await res.json().catch(() => null);
  if (!data?.ok) throw new Error("setWebhook failed: " + JSON.stringify(data).slice(0, 300));
  return url;
}

(async () => {
  console.log(`project ${PROJECT}: ${(await ensureProject()) ? "created" : "exists"}`);
  await setVars();
  console.log("deployed:", await deploy());
  console.log("webhook:", await setWebhook());
  console.log("PING_URL=https://" + PROJECT + ".pages.dev/ping?key=" + PING_KEY);
})();
