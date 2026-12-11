#!/usr/bin/env node
// Dump the current channel photo as base64 so it can be inspected/verified.
// Prints markers so the log can be parsed: PHOTO_B64_BEGIN ... PHOTO_B64_END
const token = process.env.TELEGRAM_TOKEN;
const chatId = process.env.TELEGRAM_CHAT_ID || "@ironichny_los";

const chat = await fetch(`https://api.telegram.org/bot${token}/getChat?chat_id=${encodeURIComponent(chatId)}`).then((r) => r.json());
if (!chat?.ok) { console.error("getChat failed"); process.exit(1); }
const photo = chat.result.photo;
if (!photo) { console.error("no photo"); process.exit(1); }

const file = await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${photo.big_file_id}`).then((r) => r.json());
if (!file?.ok) { console.error("getFile failed"); process.exit(1); }
console.log(`[info] file_path=${file.result.file_path} size=${file.result.file_size}`);

const bin = await fetch(`https://api.telegram.org/file/bot${token}/${file.result.file_path}`).then((r) => r.arrayBuffer());
const b64 = Buffer.from(bin).toString("base64");
console.log("PHOTO_B64_BEGIN");
for (let i = 0; i < b64.length; i += 200) console.log(b64.slice(i, i + 200));
console.log("PHOTO_B64_END");
