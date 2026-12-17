@echo off
cd /d "%~dp0"
start "" wscript.exe //nologo "%~dp0scripts\start-silent.vbs"
exit /b 0
