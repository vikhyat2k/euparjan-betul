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
echo  [4] Exit
echo.
set /p choice="Enter your choice (1-4): "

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
    exit /b 0
)

echo Invalid choice. Please enter a number between 1 and 4.
echo.
pause
goto menu


