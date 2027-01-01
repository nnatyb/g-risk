@echo off
rem CYPHER-Risk launcher for Windows. Double-click this file to start CYPHER-Risk.
setlocal
cd /d "%~dp0"
title CYPHER-Risk

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   CYPHER-Risk needs Node.js 22.13 or newer, which is not installed on this computer.
  echo   1. Download the "LTS" installer from https://nodejs.org
  echo   2. Install it with the default options
  echo   3. Double-click start.bat again
  echo.
  pause
  exit /b 1
)

rem Settings live in cypher-risk.env (copy cypher-risk.env.example to create it). Defaults work as is.
for /f "delims=" %%u in ('node --env-file-if-exists^=cypher-risk.env scripts\address.mjs') do start "" /b cmd /c "timeout /t 2 /nobreak >nul & start %%u"
node --env-file-if-exists=cypher-risk.env server.js
echo.
pause
