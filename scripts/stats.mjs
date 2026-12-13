#!/usr/bin/env node
// Append a daily snapshot of channel size to data/stats.jsonl.
// Idempotent per day: a second run on the same date does nothing.
// Dispatched by tick.yml; runs in Actions because api.telegram.org is blocked
// from the local machine.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const FILE = join(here, "..", "data", "stats.jsonl");

const token = process.env.TELEGRAM_TOKEN;
const chatId = process.env.TELEGRAM_CHAT_ID;
if (!token || !chatId) {
  console.error("[error] TELEGRAM_TOKEN and TELEGRAM_CHAT_ID must be set");
  process.exit(1);
}

async function tg(method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(`${method} failed: HTTP ${res.status} ${data?.description || ""}`);
  }
  return data.result;
}

function moscowDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

const rows = existsSync(FILE)
  ? readFileSync(FILE, "utf8").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => JSON.parse(l))
  : [];

const today = moscowDate();
if (rows.some((r) => r.date === today)) {
  console.log(`[skip] already recorded for ${today}`);
  process.exit(0);
}

const members = await tg("getChatMemberCount", { chat_id: chatId });
const chat = await tg("getChat", { chat_id: chatId });
const prev = rows.length ? rows[rows.length - 1] : null;

const row = {
  date: today,
  members,
  delta: prev ? members - prev.members : null,
  description_len: (chat.description || "").length,
  pinned: chat.pinned_message ? chat.pinned_message.message_id : null,
  at: new Date().toISOString(),
};
rows.push(row);
writeFileSync(FILE, rows.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
console.log(`[ok] ${today}: ${members} members (delta ${row.delta ?? "—"})`);
