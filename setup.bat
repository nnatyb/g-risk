@echo off
rem CYPHER-Risk guided setup for Windows. Double-click this file to choose how CYPHER-Risk is shared.
setlocal
cd /d "%~dp0"
title CYPHER-Risk setup
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   CYPHER-Risk needs Node.js 22.13 or newer, which is not installed on this computer.
  echo   Download the "LTS" installer from https://nodejs.org, install it, then double-click setup.bat again.
  echo.
  pause
  exit /b 1
)
node scripts\setup.mjs %*
echo.
pause
