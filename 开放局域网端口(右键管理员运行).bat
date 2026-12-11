@echo off
title Allow Office LAN Port 3500 (Windows Firewall)
echo ============================================================
echo   Opening Windows Firewall TCP Port 3500 for Office LAN
echo   (Right-click this file -> Run as administrator)
echo ============================================================
netsh advfirewall firewall delete rule name="Goose Procurement Board 3500" >nul 2>nul
netsh advfirewall firewall add rule name="Goose Procurement Board 3500" dir=in action=allow protocol=TCP localport=3500 profile=private,domain
if %errorlevel% neq 0 (
  echo.
  echo [ERROR] Please RIGHT-CLICK this file and choose "Run as administrator"!
  pause
  exit /b 1
)
echo.
echo [OK] Port 3500 is now open on your office LAN!
echo Coworkers on the same Wi-Fi/LAN can open http://YOUR-IP:3500
pause
