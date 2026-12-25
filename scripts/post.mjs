#!/usr/bin/env node
// Entry point for GitHub Actions. Uses only Node built-ins.
//
// Delivery protocol (avoids duplicates when the push fails):
//   1. build post
//   2. write it into state.json as `pending` and COMMIT+PUSH that intent
//   3. send to Telegram
//   4. on success: mark as published, advance the cycle, COMMIT+PUSH again
//   5. on send failure: pending stays in the repo, next run retries it;
//      after MAX_ATTEMPTS failed tries the post is dropped and the cycle
//      moves on, so the channel never freezes on one step.
import { execFileSync } from "node:child_process";
import {
  advanceCycle,
  applyPost,
  buildMeme,
  buildPoolDigest,
  buildPoolJoke,
  hashtagsFor,
  loadState,
  MAX_ATTEMPTS,
  saveState,
  sendTelegram,
  SPOILER_HTML,
  spoilerDue,
  TG_LIMIT,
  verifyBot,
} from "./bot.mjs";

const log = (...args) => console.log(...args);
const CONFIG_STATUSES = new Set([401, 403, 404]);
const NO_GIT = process.env.SKIP_GIT === "1" || process.env.SKIP_GIT === "true";
// A pending post younger than this is assumed to belong to a run that is still
// in flight (cron interval is 30 min, a run takes ~1 min). Retrying it earlier
// is exactly how the same joke gets posted twice.
const PENDING_GRACE_MS = 9 * 60 * 1000;

function fail(message) {
  console.error(`[error] ${message}`);
  process.exit(1);
}

function git(args) {
  return execFileSync("git", args, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" }).trim();
}

// Commit and push state.json. Retries the push a few times; never throws
// (a failed push must not turn into a red run, the state file is re-read
// from the repo next time and the pending record protects us from duplicates).
function commitState(message, { strict = false } = {}) {
  if (NO_GIT) {
    log("[info] SKIP_GIT=1, state.json not committed");
    return true;
  }
  try {
    if (!git(["status", "--porcelain", "state.json"])) {
      log("[info] state.json unchanged, nothing to commit");
      return true;
    }
    git(["config", "user.name", "github-actions[bot]"]);
    git(["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
    git(["add", "state.json"]);
    git(["commit", "-m", message]);
  } catch (err) {
    log(`[warn] git commit failed: ${err.message}`);
    return false;
  }
  // strict = act as a lock: the intent may only be pushed on top of the exact
  // state we read. A rejected push means another run already moved the state,
  // so this run must NOT send.
  if (strict) {
    try {
      git(["push"]);
      log("[ok] state.json pushed (lock acquired)");
      return true;
    } catch (err) {
      log(`[warn] intent push rejected, another run moved the state: ${err.message}`);
      return false;
    }
  }
  for (let i = 1; i <= 3; i++) {
    try {
      git(["push"]);
      log("[ok] state.json pushed");
      return true;
    } catch (err) {
      log(`[warn] git push attempt ${i}/3 failed: ${err.message}`);
      if (i < 3) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
        try {
          git(["pull", "--rebase", "--autostash"]);
        } catch (pullErr) {
          log(`[warn] git pull --rebase failed: ${pullErr.message}`);
        }
      }
    }
  }
  log("[error] could not push state.json; pending record is kept locally and the next run will re-read the repo copy");
  return false;
}

async function ensureConfig(token, chatId) {
  if (!token || !chatId) {
    fail("TELEGRAM_TOKEN and TELEGRAM_CHAT_ID must be set (or use DRY_RUN=1)");
  }
  if (!/^-?\d+$/.test(chatId) && !/^@[A-Za-z0-9_]{4,31}$/.test(chatId)) {
    fail(`TELEGRAM_CHAT_ID must be numeric (-100...) or @username (got ${JSON.stringify(chatId)})`);
  }
  try {
    const me = await verifyBot(token);
    log(`[info] bot @${me.username} ok`);
  } catch (err) {
    if (CONFIG_STATUSES.has(err.status)) fail(`Telegram auth/config error: ${err.message}`);
    // Network trouble on the runner is not a config error: skip quietly.
    log(`[warn] cannot reach Telegram (${err.message}); skipping this run`);
    process.exit(0);
  }
}

async function buildForStep(state) {
  const step = state.cycle % 3;
  log(`[info] cycle=${state.cycle} step=${["digest", "joke", "meme"][step]}`);
  // Two text posts, then one picture. A meme never replaces the digest slot:
  // a channel of only pictures loses the jokes, and vice versa.
  if (step === 2) {
    const meme = buildMeme(state);
    if (meme) return meme;
    log("[warn] no meme available, falling back to a joke");
    return buildPoolJoke(state);
  }
  return step === 0 ? buildPoolDigest(state) : buildPoolJoke(state);
}

function retryOrAdvance(state, reason) {
  state.attempts = (state.attempts || 0) + 1;
  if (state.attempts >= MAX_ATTEMPTS) {
    log(`[warn] ${reason}; ${MAX_ATTEMPTS} failed attempts, moving to the next step`);
    advanceCycle(state);
  } else {
    log(`[warn] ${reason}; attempt ${state.attempts}/${MAX_ATTEMPTS}, will retry next run`);
  }
  saveState(state);
  commitState(`chore: state.json after skipped step ${state.cycle % 3}`);
}

// Two runs can be started close together (manual dispatch + cron). Both check
// out the same state, both build a post and both send it. Before building,
// re-sync with the repository so a post already queued/published by the other
// run is visible here.
function syncWithRemote() {
  if (NO_GIT) return;
  try {
    git(["fetch", "origin", "main", "--depth=1"]);
    git(["reset", "--hard", "origin/main"]);
    log("[info] state.json re-synced with origin/main");
  } catch (err) {
    log(`[warn] could not re-sync with origin/main: ${err.message}`);
  }
}

async function main() {
  const token = process.env.TELEGRAM_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  const dryRun = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";

  if (!dryRun) await ensureConfig(token, chatId);

  if (!dryRun) syncWithRemote();
  const state = loadState();
  log(`[info] published_ids=${state.published_ids.length} sent_hashes=${state.sent_hashes.length}`);

  let post = state.pending;

  if (post && !dryRun && state.updated_at) {
    const ageMs = Date.now() - new Date(state.updated_at).getTime();
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < PENDING_GRACE_MS) {
      log(`[info] pending ${state.pending_kind} post is ${Math.round(ageMs / 1000)}s old, another run is likely sending it; skipping`);
      return;
    }
  }

  if (post) {
    log(`[info] retrying pending ${state.pending_kind} post (attempt ${state.pending_attempts + 1}/${MAX_ATTEMPTS})`);
  } else {
    post = await buildForStep(state);
    if (!post) {
      retryOrAdvance(state, "no post could be built");
      return;
    }
    // Easter egg: every third post hides the channel's catchphrase behind a
    // spoiler. Adding it at build time (not in the builders) keeps the rhythm
    // in one place and applies to text posts and picture captions alike.
    // Hashtags are how people find a small channel inside Telegram search:
    // nobody browses the catalog, but "гей анекдоты" is a real query. Two tags
    // per post stay tasteful and cover the feed with searchable words.
    const tags = hashtagsFor(post.tagsText || (post.kind === "meme" ? post.caption || "" : post.text), post.kind);
    if (tags) {
      if (post.photo) {
        post.caption = post.caption ? `${post.caption}\n\n${tags}` : tags;
        post.caption_html = true;
      } else {
        const withTags = `${post.text}\n\n${tags}`;
        if (withTags.length <= TG_LIMIT) post.text = withTags;
      }
    }
    if (spoilerDue(state)) {
      if (post.photo) {
        post.caption = post.caption ? `${post.caption}\n\n${SPOILER_HTML}` : SPOILER_HTML;
        post.caption_html = true;
      } else {
        const withSpoiler = `${post.text}\n\n${SPOILER_HTML}`;
        if (withSpoiler.length <= TG_LIMIT) post.text = withSpoiler;
      }
    }
    if (dryRun) {
      log("---- DRY RUN: message that would be sent ----");
      log(post.photo ? `sendPhoto ${post.photo}` : post.text);
      log("--------------------------------------------");
      return;
    }
    // Step 2 of the protocol: commit the intent first. If the intent cannot
    // be pushed, do NOT send — otherwise a duplicate is possible next run.
    state.pending = post;
    state.pending_kind = post.kind;
    state.pending_attempts = 0;
    saveState(state);
    if (!commitState(`chore: queue ${post.kind} post`, { strict: true })) {
      log("[warn] could not record the intent; not sending this run");
      return;
    }
  }

  if (dryRun) {
    log("---- DRY RUN: pending message ----");
    log(post.text);
    log("-----------------------------------");
    return;
  }

  log(`[info] sending ${post.kind} post, ${post.photo ? post.photo : post.text.length + " chars"}`);
  let sendErr = null;
  try {
    await sendTelegram(token, chatId, post);
  } catch (err) {
    sendErr = err;
  }

  if (sendErr) {
    if (CONFIG_STATUSES.has(sendErr.status)) fail(`Telegram rejected the post: ${sendErr.message}`);
    state.pending_attempts = (state.pending_attempts || 0) + 1;
    if (state.pending_attempts >= MAX_ATTEMPTS) {
      log(`[warn] send failed ${MAX_ATTEMPTS} times (${sendErr.message}); dropping the pending post and moving on`);
      state.pending = null;
      state.pending_kind = null;
      state.pending_attempts = 0;
      advanceCycle(state);
    } else {
      log(`[warn] send failed (${sendErr.message}); keeping pending for the next run`);
    }
    saveState(state);
    commitState("chore: state.json after failed send");
    return;
  }

  log(`[ok] sent ${post.kind} post`);
  applyPost(state, post);
  saveState(state);
  commitState(`chore: published ${post.kind}`);
  log("[ok] state.json updated");
}

await main();
process.exit(0);
