@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Euparjan Suite Master Menu

:menu
cls
echo ============================================================
echo      Euparjan Suite Master Menu - Betul District
echo ============================================================
echo.
echo  [1] Open Euparjan Dashboard (Reset Mode - Clear Cache)
echo  [2] Open Euparjan Scraper (Data Download / Sync)
echo  [3] Run Both (Reset Dashboard + Scraper)
echo  [4] Continuous Live Sync Daemon (Single-Login 60m/90m Auto-Sync + Render Push)
echo  [5] Run Both (Reset Dashboard + Continuous Live Sync Daemon) [1+4]
echo  [6] Exit
echo.
set "choice="
set /p choice="Enter your choice (1-6): "

if not defined choice goto :invalid
set "choice=%choice: =%"

if "%choice%"=="1" (
    set "RESET_MODE=true"
    call launch.bat
    exit /b 0
)

if "%choice%"=="2" (
    cd scraper
    call run.bat
    exit /b 0
)

if "%choice%"=="3" (
    set "RESET_MODE=true"
    set "NO_PAUSE=true"
    call launch.bat
    cd scraper
    call run.bat
    exit /b 0
)

if "%choice%"=="4" (
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0START_LIVE_SYNC.ps1"
    exit /b 0
)

if "%choice%"=="5" goto :run_dash_and_daemon
if "%choice%"=="1+4" goto :run_dash_and_daemon

if "%choice%"=="6" (
    exit /b 0
)

:invalid
echo Invalid choice. Please enter a number between 1 and 6 (or 1+4).
echo.
pause
goto menu

:run_dash_and_daemon
set "RESET_MODE=true"
set "NO_PAUSE=true"
call launch.bat
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0START_LIVE_SYNC.ps1"
exit /b 0


