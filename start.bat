@echo off
rem G-Risk launcher for Windows. Double-click this file to start G-Risk.
setlocal
cd /d "%~dp0"
title G-Risk

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   G-Risk needs Node.js 22.13 or newer, which is not installed on this computer.
  echo   1. Download the "LTS" installer from https://nodejs.org
  echo   2. Install it with the default options
  echo   3. Double-click start.bat again
  echo.
  pause
  exit /b 1
)

rem Settings live in g-risk.env (copy g-risk.env.example to create it). Defaults work as is.
if not defined GRISK_PORT set GRISK_PORT=4380
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:%GRISK_PORT%"
node --env-file-if-exists=g-risk.env server.js
echo.
pause
