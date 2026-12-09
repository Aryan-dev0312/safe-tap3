@echo off
title SafeTap v3.0 — Personal Safety & Guardian Command Server
cd /d "%~dp0"
echo.
echo ========================================================
echo   SafeTap v3.0 - College Project Presentation Launcher
echo ========================================================
echo.
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js was not found in PATH. Please install Node.js 18+.
  pause
  exit /b 1
)
echo Starting SafeTap Gateway Server on http://localhost:3000 ...
start "" http://localhost:3000
node server.js
pause
