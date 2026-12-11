#!/usr/bin/env node
// Diagnostic: what does Telegram say the channel photo is?
const token = process.env.TELEGRAM_TOKEN;
const chatId = process.env.TELEGRAM_CHAT_ID || "@ironichny_los";
const res = await fetch(`https://api.telegram.org/bot${token}/getChat?chat_id=${encodeURIComponent(chatId)}`, { signal: AbortSignal.timeout(20000) });
const data = await res.json();
if (!data?.ok) { console.error(JSON.stringify(data).slice(0, 400)); process.exit(1); }
const c = data.result;
console.log(JSON.stringify({
  title: c.title,
  username: c.username,
  photo: c.photo ? { small: c.photo.small_file_id, big: c.photo.big_file_id, unique: c.photo } : null,
}, null, 2));
