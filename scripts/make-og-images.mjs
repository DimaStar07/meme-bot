// Render a 1200x630 social preview (og:image) for each joke page.
//
// Why this matters for growth: when a reader forwards a site link, Telegram,
// WhatsApp and VK show a preview card. A single site-wide logo means the card
// says nothing, so nobody clicks. A card with the joke itself IS the content:
// the joke is readable in the chat without opening the link, which is exactly
// what gets forwarded again.
//
// Drawing is System.Drawing via PowerShell, same approach as make-cards.mjs
// (no npm deps on this machine).
//
// Usage: node scripts/make-og-images.mjs [--limit=300]
import { readFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "site", "og");
const WORK = join(ROOT, "data", "memes", "tmp");

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);
const LIMIT = Number(args.limit || 300);

const jokes = JSON.parse(readFileSync(join(ROOT, "data", "best-jokes.json"), "utf8").replace(/^\uFEFF/, ""));

// Same slug rules as build-site.mjs, so the file name matches the page.
function slug(id) {
  return String(id).replace(/[^a-zA-Z0-9_-]/g, "-");
}

// Quote/HTML entities are not a problem here: the text is drawn as plain text.
const picked = jokes
  .slice(0, LIMIT)
  .map((j) => ({ id: slug(j.id), text: j.text }))
  .filter((j) => j.text.length >= 40 && j.text.length <= 420);

if (!picked.length) {
  console.log("[info] nothing to draw");
  process.exit(0);
}

if (!existsSync(OUT_DIR)) mkdirSync(OUT_DIR, { recursive: true });
if (!existsSync(WORK)) mkdirSync(WORK, { recursive: true });

const jobPath = join(WORK, "og-job.json");
writeFileSync(jobPath, JSON.stringify(picked), "utf8");

const psPath = join(WORK, "draw-og.ps1");
writeFileSync(
  psPath,
  "\uFEFF" +
    `param([string]$Job, [string]$OutDir)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
$items = Get-Content $Job -Raw -Encoding UTF8 | ConvertFrom-Json
$made = 0
foreach ($it in $items) {
  $outFile = Join-Path $OutDir ($it.id + ".png")
  if (Test-Path $outFile) { continue }
  $text = [string]$it.text
  $W = 1200
  $H = 630
  $bmp = New-Object System.Drawing.Bitmap $W, $H
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = "AntiAlias"
  $g.TextRenderingHint = "ClearTypeGridFit"
  $bg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(15,15,18))
  $g.FillRectangle($bg, 0, 0, $W, $H)
  $accent = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255,207,77))
  # Yellow bar on the left, same brand line as the site.
  $g.FillRectangle($accent, 56, 56, 6, ($H - 112))
  $ink = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(238,238,243))

  $maxW = 1030
  $maxH = 430
  $chosen = $null
  $textLines = $text -split "\`r?\`n"
  foreach ($size in 46,42,38,34,30,27,24,21,18) {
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
    $lh = $g.MeasureString("Ад", $font).Height * 1.16
    if ($lines.Count * $lh -le $maxH) { $chosen = @{ font = $font; lines = $lines; lh = $lh }; break }
    $font.Dispose()
  }
  if ($chosen -eq $null) {
    $chosen = @{ font = (New-Object System.Drawing.Font "Segoe UI", 18); lines = @($text); lh = 24 }
  }

  $totalH = $chosen.lines.Count * $chosen.lh
  $y = ($H - $totalH) / 2 - 18
  foreach ($line in $chosen.lines) {
    $g.DrawString($line, $chosen.font, $ink, 100, $y)
    $y += $chosen.lh
  }
  $fFont = New-Object System.Drawing.Font "Segoe UI", 22, ([System.Drawing.FontStyle]::Bold)
  $g.DrawString("@ironichny_los", $fFont, $accent, 100, ($H - 74))
  $g.Dispose()
  $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  $made++
}
Write-Output "[og] $made"
`,
  "utf8"
);

let out = "";
try {
  out = execFileSync(
    "powershell",
    ["-ExecutionPolicy", "Bypass", "-File", psPath, "-Job", jobPath, "-OutDir", OUT_DIR],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }
  );
  console.log(out.trim());
} finally {
  try {
    unlinkSync(psPath);
  } catch {}
}
