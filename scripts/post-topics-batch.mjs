#!/usr/bin/env node
// One-off batch (29.12.2026): posts 120 user-supplied jokes about the four
// added topics (коч, голда, пантера, кабилджон), one per message, in order.
// These bypass the normal pool filters (isPostableJoke / isPolitical / DIRTY_RE)
// because the owner supplied them directly. Spoiler rhythm and state.json are
// kept via applyPost() so the feed keeps its every-third-post spoiler.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const STATE_PATH = join(ROOT, "state.json");
const TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const SLEEP_MS = Number(process.env.SLEEP_MS || 3500);
const DRY = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
if (!TOKEN || !CHAT_ID) { console.error("[error] TELEGRAM_TOKEN and TELEGRAM_CHAT_ID must be set"); process.exit(1); }

const SPOILER_TEXT = "Любопытный пидор";
const SPOILER_HTML = `<tg-spoiler>${SPOILER_TEXT}</tg-spoiler>`;
const TOPIC_TAG = { коч: "#коч", голда: "#голда", пантера: "#пантера", кабилджон: "#кабилджон" };

const normalizeKey = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const textHash = (t) => createHash("sha256").update(normalizeKey(t)).digest("hex").slice(0, 24);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const raw = readFileSync(STATE_PATH, "utf8").replace(/^\uFEFF/, "");
const state = JSON.parse(raw);
const sentHashes = new Set((state.sent_hashes || []).map(String));

// --- the 120 jokes, in order: 30 коч, 30 голда, 30 пантера, 30 кабилджон ---
const JOKES = JSON.parse(readFileSync(join(ROOT, "data", "topics-batch.json"), "utf8"));

let sent = 0, skipped = 0, failed = 0;
console.log(`[info] batch of ${JOKES.length} jokes, ${sentHashes.size} already in state`);

for (let i = 0; i < JOKES.length; i++) {
  const item = JOKES[i];
  const tag = TOPIC_TAG[item.topic] || "";
  let text = item.text;
  if (tag) text = `${text}\n\n${tag}`;
  // spoiler every third post, matching the channel rhythm
  const counter = (Number(state.spoiler_counter) || 0) + sent;
  if (counter % 3 === 2) text = `${text}\n\n${SPOILER_HTML}`;

  const h = textHash(text);
  if (sentHashes.has(h)) { skipped++; console.log(`[skip] #${i + 1} ${item.topic}: already sent`); continue; }

  if (DRY) { console.log(`[dry] #${i + 1} ${item.topic}: ${text.replace(/\n/g, " | ").slice(0, 80)}`); continue; }

  // send
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: CHAT_ID, text, parse_mode: "HTML" }),
    signal: AbortSignal.timeout(25000),
  }).then((r) => r.json()).catch((e) => ({ ok: false, description: String(e) }));

  if (res.ok) {
    sent++;
    sentHashes.add(h);
    (state.sent_hashes = state.sent_hashes || []).push(h);
    (state.sent_texts = state.sent_texts || []).push(text);
    state.spoiler_counter = counter + 1;
    console.log(`[ok] #${i + 1} ${item.topic} sent (counter=${counter + 1})`);
  } else if (/message is not modified/i.test(res.description || "")) {
    skipped++;
  } else {
    // 429 -> wait and retry once
    const m = /retry after (\d+)/i.exec(res.description || "");
    if (m && Number(m[1]) > 0) {
      console.log(`[wait] #${i + 1}: 429, retry after ${m[1]}s`);
      await sleep(Number(m[1]) * 1000 + 1500);
      const res2 = await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: CHAT_ID, text, parse_mode: "HTML" }), signal: AbortSignal.timeout(25000),
      }).then((r) => r.json()).catch(() => ({ ok: false }));
      if (res2.ok) { sent++; sentHashes.add(h); (state.sent_hashes = state.sent_hashes || []).push(h); (state.sent_texts = state.sent_texts || []).push(text); state.spoiler_counter = counter + 1; console.log(`[ok] #${i + 1} ${item.topic} sent after retry`); }
      else { failed++; console.log(`[err] #${i + 1}: ${res2.description}`); }
    } else { failed++; console.log(`[err] #${i + 1}: ${res.description}`); }
  }
  await sleep(SLEEP_MS);
}

console.log(`[done] sent=${sent} skipped=${skipped} failed=${failed}`);

if (!DRY && failed === 0) {
  state.updated_at = new Date().toISOString();
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2) + "\n", "utf8");
  console.log("[state] updated");
  const NO_GIT = process.env.SKIP_GIT === "1" || process.env.SKIP_GIT === "true";
  if (!NO_GIT) {
    const git = (args) => execFileSync("git", args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" }).trim();
    git(["config", "user.name", "github-actions[bot]"]);
    git(["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
    git(["add", "state.json"]);
    if (git(["status", "--porcelain", "state.json"])) git(["commit", "-m", "chore: topics batch 120 jokes (коч/голда/пантера/кабилджон)"]);
    let pushed = false;
    for (let i = 1; i <= 5; i++) {
      try { git(["pull", "--rebase", "--autostash"]); git(["push"]); pushed = true; break; }
      catch (err) { console.log(`[warn] push attempt ${i}/5 failed: ${err.message}`); await sleep(5000); }
    }
    if (!pushed) { console.log("[error] could not push state.json"); process.exit(1); }
    console.log("[state] pushed");
  }
} else if (DRY) {
  console.log("[dry] state not written");
} else {
  console.log("[warn] some failed; state.json NOT updated");
  process.exit(1);
}