Option Explicit
Dim sh, port, cmdKill

port = "3500"
Set sh = CreateObject("WScript.Shell")

cmdKill = "cmd /c for /f ""tokens=5"" %a in ('netstat -ano ^| findstr :" & port & " ^| findstr LISTENING') do taskkill /PID %a /F >nul 2>nul"
sh.Run cmdKill, 0, True

MsgBox "Procurement Board (port " & port & ") background server has been stopped.", vbInformation, "Procurement Board"
