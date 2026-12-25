// Render joke text into picture cards, so picture posts never run out.
//
// External picture sources are limited: VK's gay publics are geo-blocked,
// reddit answers 403, and Bing/joy give whatever they give. But the channel
// has 1600+ good gay jokes, and a joke rendered as a dark typographic card IS
// a picture post: it looks deliberate in the feed and it can be forwarded
// without losing the text.
//
// The drawing is done by System.Drawing in PowerShell (no npm deps).
//
// Output: data/memes/img/card-<id>.png + records appended to data/memes/pool.json
//
// Usage: node scripts/make-cards.mjs [--limit=40]
import { readFileSync, writeFileSync, existsSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isGayJoke, isPolitical } from "./bot.mjs";
import { replaceNames } from "./names.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const POOL = join(ROOT, "data", "memes", "pool.json");
const IMG = join(ROOT, "data", "memes", "img");
const WORK = join(ROOT, "data", "memes", "tmp");

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);
const LIMIT = Number(args.limit || 40);
// --all re-renders cards that already exist (used after a renderer fix).
const RERENDER = Boolean(args.all);

const jokes = JSON.parse(readFileSync(join(ROOT, "data", "best-jokes.json"), "utf8").replace(/^\uFEFF/, ""));
const memes = JSON.parse(readFileSync(POOL, "utf8").replace(/^\uFEFF/, ""));
const have = new Set(memes.map((m) => String(m.id)));

// A card needs text that fits a square without shrinking to a footnote.
// --all re-renders every existing card from the pool instead of adding new ones.
let picked = RERENDER
  ? memes
      .filter((m) => /^card-/.test(String(m.id)) && m.text)
      .map((m) => ({ id: String(m.id).replace(/^card-/, ""), text: m.text }))
      .slice(0, LIMIT)
  : jokes
      .filter((j) => {
        const len = j.text.length;
        if (len < 60 || len > 420) return false;
        if (!isGayJoke(j.text) || isPolitical(j.text)) return false;
        // An attribution line ("Роберт Куперман, Бруклин") looks odd on a card.
        if (/^[А-ЯЁ][а-яё]+ [А-ЯЁ][а-яё]+, /m.test(j.text.split("\n").pop() || "")) return false;
        if (have.has(`card-${j.id}`)) return false;
        return true;
      })
      .slice(0, LIMIT);

if (!picked.length) {
  console.log("[info] nothing new to draw");
  process.exit(0);
}

// Owner's rule: person names on cards are the same channel cast as in posts.
picked = picked.map((j) => ({ ...j, text: replaceNames(j.text) }));

// The renderer takes a JSON job file so quoting never touches the shell.
if (!existsSync(WORK)) {
  const { mkdirSync } = await import("node:fs");
  mkdirSync(WORK, { recursive: true });
}
const jobPath = join(WORK, "cards-job.json");
writeFileSync(jobPath, JSON.stringify(picked.map((j) => ({ id: j.id, text: j.text }))), "utf8");

const psScriptPath = join(WORK, "draw-cards.ps1");
writeFileSync(
  psScriptPath,
  "\uFEFF" +
    `param([string]$Job, [string]$OutDir)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
$items = Get-Content $Job -Raw -Encoding UTF8 | ConvertFrom-Json
$made = 0
foreach ($it in $items) {
  $text = [string]$it.text
  $bmp = New-Object System.Drawing.Bitmap 1080, 1080
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = "AntiAlias"
  $g.TextRenderingHint = "ClearTypeGridFit"
  $bg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(15,15,18))
  $g.FillRectangle($bg, 0, 0, 1080, 1080)
  $accent = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255,207,77))
  $g.FillRectangle($accent, 80, 90, 8, 900)
  $ink = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(238,238,243))
  $dim = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(150,150,162))

  # Try decreasing sizes until the wrapped text fits the box.
  $maxW = 820
  $maxH = 760
  $chosen = $null
  # Dialogue lines must stay on their own line: splitting only on spaces merges
  # "— реплика" back into the previous one and the card reads as a paragraph.
  $textLines = $text -split "\`r?\`n"
  foreach ($size in 62,56,50,45,40,36,32,28,25) {
    $font = New-Object System.Drawing.Font "Segoe UI", $size, ([System.Drawing.FontStyle]::Regular)
    $lines = New-Object System.Collections.ArrayList
    foreach ($tl in $textLines) {
      # NOTE: inside a JS template literal a lone "\s" collapses to "s", so the
      # backslash must be doubled; otherwise PowerShell splits on the letter s.
      $words = $tl.Trim() -split "\\s+"
      $cur = ""
      foreach ($w in $words) {
        if ($w -eq "") { continue }
        $try = if ($cur -eq "") { $w } else { "$cur $w" }
        $m = $g.MeasureString($try, $font)
        if ($m.Width -le $maxW) { $cur = $try } else { [void]$lines.Add($cur); $cur = $w }
      }
      if ($cur -ne "") { [void]$lines.Add($cur) }
    }
    $lh = $g.MeasureString("Ад", $font).Height * 1.18
    if ($lines.Count * $lh -le $maxH) { $chosen = @{ font = $font; lines = $lines; lh = $lh }; break }
    $font.Dispose()
  }
  if ($chosen -eq $null) {
    $chosen = @{ font = (New-Object System.Drawing.Font "Segoe UI", 25); lines = @($text); lh = 32 }
  }

  $totalH = $chosen.lines.Count * $chosen.lh
  $y = (1080 - $totalH) / 2 - 30
  foreach ($line in $chosen.lines) {
    $g.DrawString($line, $chosen.font, $ink, 128, $y)
    $y += $chosen.lh
  }
  $fFont = New-Object System.Drawing.Font "Segoe UI", 26, ([System.Drawing.FontStyle]::Bold)
  $g.DrawString("@ironichny_los", $fFont, $accent, 128, 960)
  $g.Dispose()
  $out = Join-Path $OutDir ("card-" + $it.id + ".png")
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  $made++
}
Write-Output "[cards] $made"
`,
  "utf8"
);

try {
  const out = execFileSync("powershell", ["-ExecutionPolicy", "Bypass", "-File", psScriptPath, "-Job", jobPath, "-OutDir", IMG], {
    encoding: "utf8",
  });
  console.log(out.trim());
} finally {
  try {
    unlinkSync(psScriptPath);
  } catch {}
}

let added = 0;
for (const j of picked) {
  const img = `data/memes/img/card-${j.id}.png`;
  if (!existsSync(join(ROOT, img))) continue;
  if (have.has(`card-${j.id}`)) continue; // re-render: record already exists
  const record = {
    id: `card-${j.id}`,
    img,
    hash: `card-${j.id}`,
    votes: 0,
    w: 1080,
    h: 1080,
    text: j.text,
    source: "card:joke",
    verdict: "ok",
    reason: "карточка из шутки канала",
    ocr_done: true,
    ocr_error: null,
  };
  memes.push(record);
  added++;
}

writeFileSync(POOL, JSON.stringify(memes, null, 1) + "\n", "utf8");
console.log(`[ok] added ${added} joke cards to the meme pool (total ${memes.length})`);
