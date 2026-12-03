@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Euparjan Dashboard Launcher

echo --------------------------------------------------
echo      Euparjan Dashboard - Betul KMS 2026-27
echo --------------------------------------------------
echo(

echo [1/3] Checking environment...
node -v >nul 2>&1
if errorlevel 1 goto :missing_node

if not exist "node_modules\" goto :missing_modules

echo [2/3] Starting Development Server...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":5180" ^| findstr "LISTENING"') do taskkill /f /pid %%a >nul 2>&1
start "Euparjan Server" cmd /k "cd /d ""%~dp0"" && node node_modules\vite\bin\vite.js --port 5180 --strictPort --host 0.0.0.0"

echo [3/3] Waiting for server on port 5180...
set "port=5180"
set "max_retries=15"
set "retry_count=0"

:wait_loop
netstat -ano | findstr ":%port%" | findstr "LISTENING" >nul
if not errorlevel 1 goto :server_ready

set /a retry_count+=1
if %retry_count% geq %max_retries% goto :slow_start

<nul set /p =.
timeout /t 1 /nobreak >nul
goto :wait_loop

:slow_start
echo(
echo [WARNING] Server is taking longer than expected.
echo Opening browser anyway...

:server_ready
echo(
echo Opening Dashboard in browser...
if "%RESET_MODE%"=="true" (
    explorer "http://127.0.0.1:%port%/?reset=true"
) else (
    explorer "http://127.0.0.1:%port%"
)

echo(
echo --------------------------------------------------
echo Dashboard should now be open.
echo Keep the "Euparjan Server" window open while using the app.
echo(
echo To access on your Mobile/Phone:
echo  1. Connect your phone to the same Wi-Fi as this PC.
echo  2. Open cmd.exe on this PC and type 'ipconfig' to find your IPv4 address.
echo  3. Visit http://[your-ip-address]:%port% on your phone!
echo --------------------------------------------------
echo(
if not "%NO_PAUSE%"=="true" pause
exit /b 0

:missing_node
echo [ERROR] Node.js is not installed or not in PATH.
echo Please install Node.js from https://nodejs.org/
echo(
pause
exit /b 1

:missing_modules
echo [ERROR] Dependencies for node_modules are missing.
echo(
echo [ACTION] Please run FIRST_TIME_SETUP.bat first to install them.
echo(
pause
exit /b 1
