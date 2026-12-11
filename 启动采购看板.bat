@echo off
cd /d "%~dp0"
title Goose Procurement Logistics Board (LAN Server)
echo ============================================================
echo   Goose Procurement Logistics Board v1.0 (LAN Host)
echo ============================================================

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js not found. Please install from https://nodejs.org/
  pause
  exit /b 1
)

if not exist ".env" (
  echo [WARN] .env not found! Copying .env.example to .env ...
  copy ".env.example" ".env" >nul
  echo Please edit .env to fill in LINGXING_MCP_KEY, BUYER_TOKENS, and FEISHU_WEBHOOK_URL.
  notepad ".env"
)

echo Stopping any old server on port 3500 ...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3500 ^| findstr LISTENING') do taskkill /PID %%a /F >nul 2>nul
timeout /t 1 /nobreak >nul

echo Starting LAN Procurement Board on 0.0.0.0:3500 ...
echo Keep this window open so coworkers in the office can access the LAN URL!
echo.
start "" cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:3500"
node server/index.mjs
pause
