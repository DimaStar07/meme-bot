// Reformat scraped anekdot.ru texts for Telegram.
// The archive keeps the narrow hard wrap from the HTML (~60 chars), which reads
// as a crooked column in Telegram. Rule: a line continues the previous one only
// if the previous line ends mid-sentence AND the new line starts lowercase.
// Everything else (dialogues with "-", "Мама - сыну:", short titles) stays.
export function cleanJokeText(raw) {
  const lines = String(raw || "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/[ \t]{2,}/g, " ").trim())
    .filter(Boolean);

  const out = [];
  for (const line of lines) {
    const prev = out[out.length - 1];
    const prevEndsMidSentence = prev && !/[.!?…:;)\]»"”]$/.test(prev);
    const startsLower = /^[а-яёa-z(]/.test(line);
    const isDialogue = /^[-—–]\s/.test(line);
    if (prevEndsMidSentence && startsLower && !isDialogue) {
      out[out.length - 1] = prev + " " + line;
    } else {
      out.push(line);
    }
  }

  // A short opening line without a full stop is a title, keep it apart.
  return out
    .join("\n")
    .replace(/\s+([,.!?;:])/g, "$1")
    .trim();
}
