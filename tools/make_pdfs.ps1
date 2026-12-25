# BTSPath - makes a PDF copy of every PowerPoint course, for phones.
#
#   powershell -ExecutionPolicy Bypass -File tools\make_pdfs.ps1
#   python tools/build_manifest.py
#
# Needs Microsoft PowerPoint. The PDF files go to pdf/<course id>.pdf.
# It works on temporary copies: the files in resources/ are never opened or changed.
# A course that already has its PDF is skipped (delete the PDF to make it again).

param([int]$Max = 1000)
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root "pdf"
if (-not (Test-Path $out)) { New-Item -ItemType Directory $out | Out-Null }
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("btspath-pdf-" + [guid]::NewGuid())
New-Item -ItemType Directory $tmp | Out-Null

$manifest = [IO.File]::ReadAllText((Join-Path $root "data\manifest.json"), [Text.Encoding]::UTF8) | ConvertFrom-Json
$todo = @($manifest.resources | Where-Object {
  $_.type -in "ppt", "pptx" -and -not (Test-Path (Join-Path $out ($_.id + ".pdf")))
} | Select-Object -First $Max)
Write-Output "$($todo.Count) course(s) to convert"

$app = New-Object -ComObject PowerPoint.Application
$failed = 0
try {
  $app.AutomationSecurity = 3   # never run macros
  $app.DisplayAlerts = 1        # no dialog boxes
  foreach ($r in $todo) {
    $deck = $null
    try {
      $source = Join-Path $root ([Uri]::UnescapeDataString($r.path))
      $copy = Join-Path $tmp ($r.id + "." + $r.type)
      $pdf = Join-Path $tmp ($r.id + ".pdf")
      Copy-Item -LiteralPath $source -Destination $copy
      (Get-Item -LiteralPath $copy).IsReadOnly = $false
      $deck = $app.Presentations.Open($copy, -1, 0, 0)   # read only, no window
      $slides = $deck.Slides.Count
      $hidden = @($deck.Slides | Where-Object { $_.SlideShowTransition.Hidden }).Count
      $deck.SaveAs($pdf, 32)                             # 32 = PDF
      $deck.Close(); $deck = $null
      Move-Item -LiteralPath $pdf -Destination $out
      $size = (Get-Item (Join-Path $out ($r.id + ".pdf"))).Length
      Write-Output "OK $($r.id) slides=$slides hidden=$hidden bytes=$size"
    } catch {
      $failed++
      Write-Output "FAILED $($r.id): $($_.Exception.Message)"
      if ($deck) { try { $deck.Close() } catch {} }
    }
  }
} finally {
  if ($app.Presentations.Count -eq 0) { $app.Quit() }    # keep PowerPoint if the owner has files open
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
  Remove-Item -LiteralPath $tmp -Recurse -Force
}
Write-Output "Finished, $failed failed"
if ($failed) { exit 1 }
