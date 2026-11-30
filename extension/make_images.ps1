param([string]$Out = "D:\Games\MultiworldWheel\extension\images")
Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory -Force $Out | Out-Null

function C([string]$hex, [int]$a = 255) {
  $h = $hex.TrimStart('#')
  [System.Drawing.Color]::FromArgb($a, [Convert]::ToInt32($h.Substring(0,2),16), [Convert]::ToInt32($h.Substring(2,2),16), [Convert]::ToInt32($h.Substring(4,2),16))
}
$slice = @((C "e86368"), (C "5c9eee"), (C "5cbc7b"), (C "f0c840"))
$red = C "d91e26"; $bg = C "0f1120"; $panel = C "181b2e"; $ink = C "eceefb"; $muted = C "9ca2c4"; $line = C "2b2f4a"

function New-Canvas([int]$w, [int]$h) {
  $bmp = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'; $g.InterpolationMode = 'HighQualityBicubic'
  $g.Clear([System.Drawing.Color]::Transparent)
  return @($bmp, $g)
}

# Wheel centred at (cx, cy), radius r, n slices; pointer on the right edge.
function Draw-Wheel($g, [float]$cx, [float]$cy, [float]$r, [int]$n, [float]$rot = -12, [bool]$pointer = $true, [bool]$sep = $true) {
  $step = 360.0 / $n
  for ($i = 0; $i -lt $n; $i++) {
    $c = $i % 4
    if ($n -gt 1 -and $i -eq $n - 1 -and $c -eq 0) { $c = 2 }
    $b = New-Object System.Drawing.SolidBrush $slice[$c]
    $g.FillPie($b, $cx - $r, $cy - $r, 2 * $r, 2 * $r, $rot + $i * $step, $step)
    $b.Dispose()
  }
  if ($sep) {
    $p = New-Object System.Drawing.Pen ((C "14182a" 90)), ([Math]::Max(1, $r / 60))
    for ($i = 0; $i -lt $n; $i++) {
      $a = ($rot + $i * $step) * [Math]::PI / 180
      $g.DrawLine($p, $cx, $cy, $cx + $r * [Math]::Cos($a), $cy + $r * [Math]::Sin($a))
    }
    $p.Dispose()
  }
  $hub = [Math]::Max(2, $r * 0.16)
  $g.FillEllipse([System.Drawing.Brushes]::White, $cx - $hub, $cy - $hub, 2 * $hub, 2 * $hub)
  if ($pointer) {
    $ph = $r * 0.17; $pl = $r * 0.28
    $tip = $cx + $r - $pl * 0.55
    $pts = [System.Drawing.PointF[]]@(
      (New-Object System.Drawing.PointF ($tip), $cy),
      (New-Object System.Drawing.PointF ($tip + $pl), ($cy - $ph)),
      (New-Object System.Drawing.PointF ($tip + $pl), ($cy + $ph)))
    $wp = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), ([Math]::Max(1.5, $r / 22))
    $wp.LineJoin = 'Round'
    $g.DrawPolygon($wp, $pts)
    $rb = New-Object System.Drawing.SolidBrush $red
    $g.FillPolygon($rb, $pts)
    $wp.Dispose(); $rb.Dispose()
  }
}

function Fill-Round($g, $brush, [float]$x, [float]$y, [float]$w, [float]$h, [float]$rad) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = 2 * $rad
  $path.AddArc($x, $y, $d, $d, 180, 90); $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90); $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure(); $g.FillPath($brush, $path); $path.Dispose()
}
function Text($g, [string]$s, [float]$size, $color, [float]$x, [float]$y, [string]$style = "Regular") {
  $f = New-Object System.Drawing.Font "Segoe UI", $size, ([System.Drawing.FontStyle]::$style), ([System.Drawing.GraphicsUnit]::Pixel)
  $b = New-Object System.Drawing.SolidBrush $color
  $g.DrawString($s, $f, $b, $x, $y); $f.Dispose(); $b.Dispose()
}
function Save($pair, [string]$name) { $pair[1].Dispose(); $pair[0].Save((Join-Path $Out $name), [System.Drawing.Imaging.ImageFormat]::Png); $pair[0].Dispose() }

# 1. Logo 100x100: the wheel on a dark rounded tile
$c = New-Canvas 100 100; $g = $c[1]
Fill-Round $g (New-Object System.Drawing.SolidBrush $bg) 0 0 100 100 18
Draw-Wheel $g 46 50 38 8
Save $c "logo-100x100.png"

# 2. Taskbar 24x24: four quarters and the pointer, no lines (too small for them)
$c = New-Canvas 24 24; $g = $c[1]
Draw-Wheel $g 11 12 10 4 -45 $true $false
Save $c "taskbar-24x24.png"

# 3. Discovery 300x200: wheel and name
$c = New-Canvas 300 200; $g = $c[1]
$g.Clear($bg)
Draw-Wheel $g 78 100 62 10
Text $g "Multiworld" 22 $ink 158 66 "Bold"
Text $g "Vote" 22 (C "8a8dff") 158 92 "Bold"
Text $g "Chat picks the games" 12 $muted 160 126
Save $c "discovery-300x200.png"

# 4. Screenshot 1024x768: a stream frame with the vote box open
$c = New-Canvas 1024 768; $g = $c[1]
$g.Clear($bg)
$lg = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Rectangle 0, 0, 1024, 768), (C "1b1f3a"), (C "0b0d18"), 60
$g.FillRectangle($lg, 0, 0, 1024, 768); $lg.Dispose()
Draw-Wheel $g 330 384 250 12 -8
Text $g "Archipelago multiworld" 22 $muted 40 30 "Bold"
# vote box
$bx = 690; $by = 90; $bw = 300; $bh = 590
Fill-Round $g (New-Object System.Drawing.SolidBrush (C "181b2e" 245)) $bx $by $bw $bh 14
Text $g "Next multiworld game" 18 $ink ($bx + 16) ($by + 14) "Bold"
Text $g "2:41" 16 $ink ($bx + $bw - 52) ($by + 16) "Bold"
Text $g "2 of 3 votes left. Tap one of yours to take it back." 11 $muted ($bx + 16) ($by + 42)
Fill-Round $g (New-Object System.Drawing.SolidBrush (C "ffffff" 16)) ($bx + 14) ($by + 66) ($bw - 28) 30 7
Text $g "Search games" 13 $muted ($bx + 24) ($by + 72)
$tabs = @(@("All", "eceefb"), @("Short", "2fc7b4"), @("Long", "8d84ff"), @("Fun", "ffb02e"), @("Meme", "ff6fae"))
$tx = $bx + 14
for ($i = 0; $i -lt $tabs.Count; $i++) {
  $w = 14 + 8 * $tabs[$i][0].Length
  if ($i -eq 0) { Fill-Round $g (New-Object System.Drawing.SolidBrush (C "eceefb")) $tx ($by + 104) $w 24 12; Text $g $tabs[$i][0] 12 (C "14182a") ($tx + 7) ($by + 108) "Bold" }
  else { $p = New-Object System.Drawing.Pen (C "ffffff" 40), 1; $g.DrawArc($p, $tx, $by + 104, 24, 24, 90, 180); $g.DrawArc($p, $tx + $w - 24, $by + 104, 24, 24, 270, 180); $g.DrawLine($p, $tx + 12, $by + 104, $tx + $w - 12, $by + 104); $g.DrawLine($p, $tx + 12, $by + 128, $tx + $w - 12, $by + 128); $p.Dispose(); Text $g $tabs[$i][0] 12 $muted ($tx + 7) ($by + 108) "Bold" }
  $tx += $w + 6
}
$games = @(
  @("Ape Escape", "Long", "8d84ff", 4, $false), @("Bomberman 64", "Short", "2fc7b4", 2, $false),
  @("Celeste", "Long", "8d84ff", 7, $true), @("Cookie Clicker", "Fun", "ffb02e", 3, $false),
  @("Diddy Kong Racing", "Long", "8d84ff", 1, $false), @("Doom 1993", "Short", "2fc7b4", 5, $false),
  @("Garfield Kart: Furious Racing", "Meme", "ff6fae", 6, $false), @("Kirby's Dream Land", "Short", "2fc7b4", 2, $false),
  @("Ocarina of Time", "Long", "8d84ff", 3, $false), @("Tomba!", "Long", "8d84ff", 2, $false))
$gy = $by + 142
foreach ($row in $games) {
  Fill-Round $g (New-Object System.Drawing.SolidBrush (C "ffffff" 14)) ($bx + 14) $gy ($bw - 28) 40 8
  if ($row[4]) { $p = New-Object System.Drawing.Pen (C "ff4148"), 2; $g.DrawRectangle($p, $bx + 15, $gy + 1, $bw - 30, 38); $p.Dispose() }
  Text $g $row[0] 13 $ink ($bx + 24) ($gy + 4) "Bold"
  Text $g ($row[1].ToUpper() + $(if ($row[4]) { "  -  YOUR VOTE" } else { "" })) 9 (C $row[2]) ($bx + 24) ($gy + 23) "Bold"
  Text $g ([string]$row[3]) 13 $(if ($row[4]) { C "ff4148" } else { $muted }) ($bx + $bw - 42) ($gy + 11) "Bold"
  $gy += 44
}
Save $c "screenshot-1024x768.png"

Get-ChildItem $Out | ForEach-Object { $img = [System.Drawing.Image]::FromFile($_.FullName); "{0}  {1}x{2}" -f $_.Name, $img.Width, $img.Height; $img.Dispose() }
