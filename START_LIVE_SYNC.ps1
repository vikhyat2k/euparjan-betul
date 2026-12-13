$Host.UI.RawUI.WindowTitle = "E-Uparjan Continuous Live Sync"
Set-Location "f:\AI Projects\Anti Gravity\Euparjan\scraper"
Write-Host "Starting E-Uparjan Continuous Live Sync Daemon..." -ForegroundColor Cyan
Write-Host "Keep-Alive: 6 min | Fast Reports: 60 min | Slots: 90 min | Transport: 08:00-10:00 & 22:00-24:00 IST | Auto-Push to Render" -ForegroundColor Gray
Write-Host ""
node daemon_sync.js
if ($LASTEXITCODE -ne 0) {
  Write-Host "`nDaemon exited with code $LASTEXITCODE. Press Enter to close..." -ForegroundColor Red
  Read-Host
}
