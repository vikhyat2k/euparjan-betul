@echo off
setlocal

echo ============================================================
echo   E-Uparjan Scraper Suite - Betul District (KMS 2026-27)
echo   Tip: First-time users should choose [0] for full daily sync.
echo ============================================================
echo.
echo [0] FULL DAILY SYNC (All Reports) - RECOMMENDED
echo     -^> Runs Slots + Reconciliation + KMS Reports in one go.
echo [1] Slot Bookings Only
echo     -^> Downloads farmer-wise slot bookings ^& 7-day validity Excel.
echo [2] Reconciliation Data (PND + Actual Purchase)
echo     -^> Downloads Purchase Not Done ^& Paddy Purchase for Slot matching.
echo [3] Farmer Payment Status (JIT Portal)
echo     -^> Opens jit.nic.in to capture farmer payment summary.
echo [4] Actual Purchase Only (Skip PND)
echo     -^> Faster option if you only need live procurement totals.
echo [5] Bag / Bardana Analysis
echo     -^> Compares packed bag quantities vs daily purchase report.
echo [6] KMS Extra Reports (Deleted Slots, Bardana, AC Note, R2T)
echo     -^> Downloads 5 key KMS tracking sheets into one Excel/JSON.
echo [7] Check Portal Links (Pre-Flight Health Check)
echo     -^> Tests which PPMS2026 report pages are working or down.
echo [8] Clear Saved Login (Force Fresh CAPTCHA Login)
echo     -^> Use this if your session expired or you want to switch user.
echo.
set /p choice="Enter your choice (0-8): "

echo.
if "%choice%"=="8" (
    if exist "output\state.json" (
        del /q "output\state.json"
        echo Saved login session cleared. Next run will prompt for fresh login.
    ) else (
        echo No saved login session found.
    )
    pause
    exit /b 0
)

echo [1/1] Starting selected scraper...
echo A Chrome window will open (reusing saved session if still active).
echo.

if "%choice%"=="0" (
    node master_scraper.js
    call :sync_render
)
if "%choice%"=="1" (
    node slot_scraper.js
    call :sync_render
)
if "%choice%"=="2" (
    node recon_scraper.js
    call :sync_render
)
if "%choice%"=="3" (
    node jit_scraper.js
    call :sync_render
)
if "%choice%"=="4" (
    node recon_scraper.js --procurement-only
    call :sync_render
)
if "%choice%"=="5" (
    node beg_analysis_scraper.js
    call :sync_render
)
if "%choice%"=="6" (
    node kms_reports_scraper.js
    call :sync_render
)
if "%choice%"=="7" node health_check.js

echo.
echo Done. Check the output\ folder for results.

:rerun_menu
echo.
echo ============================================================
echo  Next Step - What would you like to do?
echo ============================================================
echo  [1] Rerun Slot Bookings Only
echo      (Refresh farmer slot list ^& 7-day validity report)
echo  [2] Rerun Reconciliation (PND + Actual Purchase)
echo      (Refresh purchase vs pending slot matching data)
echo  [3] Rerun Full Daily Sync (All 3 Phases)
echo      (Slots + Reconciliation + KMS Extra Reports together)
echo  [4] Run KMS Extra Reports Only
echo      (Deleted Slots, Ready-to-Transport, Pending ^>7d, AC Note, Bardana)
echo  [5] Check Portal Links (Health Check)
echo      (Verify which PPMS2026 report URLs are live right now)
echo  [6] Done / Exit
echo      (Close this window ^& click "Sync Scraper" in the Dashboard)
echo.
set /p rerun_choice="Enter your choice (1-6): "

if "%rerun_choice%"=="1" (
    node slot_scraper.js
    call :sync_render
    goto rerun_menu
)
if "%rerun_choice%"=="2" (
    node recon_scraper.js
    call :sync_render
    goto rerun_menu
)
if "%rerun_choice%"=="3" (
    node master_scraper.js
    call :sync_render
    goto rerun_menu
)
if "%rerun_choice%"=="4" (
    node kms_reports_scraper.js
    call :sync_render
    goto rerun_menu
)
if "%rerun_choice%"=="5" (
    node health_check.js
    goto rerun_menu
)
if "%rerun_choice%"=="6" goto end

goto rerun_menu

:sync_render
echo.
echo [Render Sync] Uploading latest scraper data to Render.com...
node push_to_render.js
exit /b 0

:end
echo Exiting E-Uparjan Scraper Suite.
pause
