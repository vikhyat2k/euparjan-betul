@echo off
:: This script will install all necessary dependencies for the Euparjan Suite.
:: If Node.js is missing, it will attempt to install it automatically.

title Euparjan Setup Tool
echo Checking system requirements...
echo --------------------------------------------------

:: Check if Node.js is available
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [!] Node.js is not found on your system.
    echo [>] Attempting to install Node.js automatically via Windows Package Manager...
    echo.
    
    :: Try to use winget via powershell to avoid batch crashes
    powershell -Command "winget install OpenJS.NodeJS.LTS --silent --accept-package-agreements --accept-source-agreements"
    
    if %errorlevel% neq 0 (
        echo [X] Automatic installation failed or was cancelled.
        echo.
        echo Please manually install Node.js from the official website:
        echo https://nodejs.org/dist/v20.12.2/node-v20.12.2-x64.msi
        echo.
        echo After installing, please RESTART your computer and run this script again.
        pause
        exit /b 1
    )
    
    echo.
    echo --------------------------------------------------
    echo [SUCCESS] Node.js has been installed!
    echo [ACTION] Please CLOSE this window and run FIRST_TIME_SETUP.bat AGAIN.
    echo --------------------------------------------------
    pause
    exit /b 0
)

echo [OK] Node.js is already installed.
echo.

:: Install Main Dependencies
echo [1/3] Installing Dashboard components...
call npm install
if %errorlevel% neq 0 goto :failed

:: Install Scraper Dependencies
echo.
echo [2/3] Installing Scraper components...
cd scraper
call npm install
if %errorlevel% neq 0 goto :failed

:: Install Playwright Chromium
echo.
echo [3/3] Downloading Browser for Scraper (Playwright Chromium)...
echo This might take a few minutes...
call npx playwright install chromium
if %errorlevel% neq 0 (
    echo [!] Playwright install failed. Retrying...
    call npx playwright install chromium
)

cd ..

echo.
echo --------------------------------------------------
echo [ALL DONE!] Everything is ready.
echo.
echo To start Dashboard:  Double-click launch.bat
echo To start Scraper:    Double-click scraper\run.bat
echo --------------------------------------------------
pause
exit /b 0

:failed
echo.
echo [X] SETUP FAILED!
echo Possible reasons:
echo 1. No internet connection.
echo 2. Node.js was just installed (you need to restart your computer).
echo 3. Permission issues (try running as Administrator).
echo.
pause
exit /b 1
