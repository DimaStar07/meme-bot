#!/usr/bin/env node
// One-shot restore of posts that filtering removed on 13.12.
// The channel owner decided humour must not be filtered: everything goes back.
//
// Sends each entry of data/republish.json as a NEW message and records the id in
// data/republish-done.json. It does NOT touch state.json: every joke restored
// here was already published once, so its id/hash is in state already and the
// pool cannot repeat it. That keeps this script out of the strict-push race
// with post.mjs.
// Manual run only (workflow republish.yml).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { sendTelegram } from "./bot.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const QUEUE = join(here, "..", "data", "republish.json");
const DONE = join(here, "..", "data", "republish-done.json");

const token = process.env.TELEGRAM_TOKEN;
const chatId = process.env.TELEGRAM_CHAT_ID;
if (!token || !chatId) {
  console.error("[error] TELEGRAM_TOKEN and TELEGRAM_CHAT_ID must be set");
  process.exit(1);
}

const queue = JSON.parse(readFileSync(QUEUE, "utf8").replace(/^\uFEFF/, ""));
const done = existsSync(DONE) ? JSON.parse(readFileSync(DONE, "utf8")) : { restored: [] };
done.restored ||= [];
const already = new Set(done.restored.map((r) => String(r.source_id)));

let sent = 0;
for (const item of queue.posts || []) {
  const key = String(item.source_id);
  if (already.has(key)) {
    console.log(`[skip] ${key} already restored`);
    continue;
  }
  await sendTelegram(token, chatId, { text: item.text });
  console.log(`[ok] source ${key} reposted (${item.text.length} chars)`);
  done.restored.push({
    source_id: item.source_id,
    kind: item.kind,
    at: new Date().toISOString(),
    chars: item.text.length,
  });
  writeFileSync(DONE, JSON.stringify(done, null, 2) + "\n", "utf8");
  sent++;
}

console.log(`[done] reposted ${sent} post(s)`);
