@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "scripts\windows.ps1" -Action update
if errorlevel 1 pause
