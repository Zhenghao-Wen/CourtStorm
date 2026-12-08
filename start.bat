@echo off
setlocal
cd /d "%~dp0"
title CourtStorm - 5v5 Basketball
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo [ERROR] Node.js 18+ is required. Install it from https://nodejs.org/
  echo.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing dependencies...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo [ERROR] npm install failed. Check your network or npm registry.
    pause
    exit /b 1
  )
)
echo Building CourtStorm...
call npm run build
if errorlevel 1 (
  echo.
  echo [ERROR] Build failed.
  pause
  exit /b 1
)
echo.
echo Starting CourtStorm at http://127.0.0.1:5178
echo Close this window to stop the server.
echo.
call npm run preview -- --open
pause
