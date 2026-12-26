Option Explicit
Dim sh, fso, base, command, arg
Set sh=CreateObject("WScript.Shell")
Set fso=CreateObject("Scripting.FileSystemObject")
base=fso.GetParentFolderName(WScript.ScriptFullName)
If LCase(fso.GetFileName(base))="scripts" Then base=fso.GetParentFolderName(base)
command="powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File """ & base & "\scripts\windows.ps1"" -Action start"
For Each arg In WScript.Arguments
  If LCase(arg)="--silent" Then command=command & " -Silent"
Next
WScript.Quit sh.Run(command,0,True)
