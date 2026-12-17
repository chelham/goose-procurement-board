Option Explicit
Dim sh, fso, baseDir, dataDir, envFile, envEx, port, url, silent, i, arg, cmdKill, cmdStart, rc

port = "3500"
url = "http://localhost:" & port

Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
If LCase(fso.GetFileName(baseDir)) = "scripts" Then
  baseDir = fso.GetParentFolderName(baseDir)
End If
dataDir = baseDir & "\data"
envFile = baseDir & "\.env"
envEx = baseDir & "\.env.example"

silent = False
For i = 0 To WScript.Arguments.Count - 1
  arg = LCase(Trim(WScript.Arguments(i)))
  If arg = "--silent" Or arg = "-s" Or arg = "--no-browser" Then
    silent = True
  End If
Next

rc = sh.Run("cmd /c where node >nul 2>nul", 0, True)
If rc <> 0 Then
  If Not silent Then
    MsgBox "Node.js not found! Please install Node.js from https://nodejs.org/ first.", vbCritical, "Procurement Board"
  End If
  WScript.Quit 1
End If

If Not fso.FileExists(envFile) And fso.FileExists(envEx) Then
  fso.CopyFile envEx, envFile, False
  If Not silent Then
    sh.Run "notepad.exe """ & envFile & """", 1, False
  End If
End If

If Not fso.FolderExists(dataDir) Then
  fso.CreateFolder dataDir
End If

sh.CurrentDirectory = baseDir

cmdKill = "cmd /c for /f ""tokens=5"" %a in ('netstat -ano ^| findstr :" & port & " ^| findstr LISTENING') do taskkill /PID %a /F >nul 2>nul"
sh.Run cmdKill, 0, True
WScript.Sleep 600

cmdStart = "cmd /c ""cd /d """ & baseDir & """ && node server\index.mjs >> data\server.log 2>&1"""
sh.Run cmdStart, 0, False

If Not silent Then
  Dim tries, chk
  For tries = 1 To 12
    WScript.Sleep 400
    chk = sh.Run("cmd /c netstat -ano | findstr :" & port & " | findstr LISTENING >nul 2>nul", 0, True)
    If chk = 0 Then Exit For
  Next
  sh.Run url, 1, False
End If
