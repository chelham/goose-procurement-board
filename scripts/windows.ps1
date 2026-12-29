param([ValidateSet('start','stop','update')] [string]$Action='start', [switch]$Silent)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$entry=Join-Path $root 'server\index.mjs'
$ownerPath=Join-Path $root 'data\process.json'
$log=Join-Path $root 'data\server.log'
$errlog=Join-Path $root 'data\error.log'
function Get-BoardProcess {
  if (!(Test-Path -LiteralPath $ownerPath)) {return}
  $owner=Get-Content -LiteralPath $ownerPath -Raw | ConvertFrom-Json
  $proc=Get-Process -Id $owner.id -ErrorAction SilentlyContinue
  if (!$proc -or $proc.ProcessName -ne 'node' -or $proc.StartTime.ToUniversalTime().Ticks.ToString() -ne $owner.start) {return}
  $cmd=(Get-CimInstance Win32_Process -Filter "ProcessId = $($proc.Id)").CommandLine
  if ($cmd -and $cmd.Contains($entry)) {return $proc}
}
function Stop-BoardProcess {
  $proc=Get-BoardProcess
  if ($proc) {
    $proc.Kill()
    if (!$proc.WaitForExit(10000)) {throw 'Could not stop the board'}
    Remove-Item -LiteralPath $ownerPath
  }
}
function Start-BoardProcess {
  if (!(Test-Path -LiteralPath '.env')) {
    Copy-Item .env.example .env
    if (!$Silent) {Start-Process notepad.exe -ArgumentList '.env' -Wait}
  }
  $port=(& node --input-type=module -e "import './server/env.mjs';console.log(Number(process.env.PORT||3500))")
  if (!$port -or $LASTEXITCODE -ne 0) {throw 'Check node and .env'}
  if (!(Get-BoardProcess)) {
    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {throw 'Port occupied. Stop the previous instance first.'}
    foreach ($path in @($log,$errlog)) {
      if ((Test-Path $path) -and (Get-Item $path).Length -gt 10485760) { Move-Item $path "$path.old" -Force }
    }
    $proc=Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList ('"'+$entry+'"') -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError $errlog -PassThru
    @{id=$proc.Id;start=$proc.StartTime.ToUniversalTime().Ticks.ToString()} | ConvertTo-Json | Set-Content $ownerPath
  }
  $url="http://127.0.0.1:$port"
  for ($i=0;$i -lt 40;$i++) {
    Start-Sleep -Milliseconds 500
    if (!(Get-BoardProcess)) {throw 'Startup failed. Check data/error.log'}
    try {$status=Invoke-RestMethod "$url/api/health" -TimeoutSec 2} catch {continue}
    if ($status.ok) {
      if (!$Silent) {Start-Process $url}
      return
    }
  }
  throw 'Timed out. Check data/error.log'
}
try {
  New-Item -ItemType Directory -Force -Path (Join-Path $root 'data') | Out-Null
  if ($Action -eq 'stop') { Stop-BoardProcess; exit 0 }
  if ([int](& node -p "process.versions.node.split('.')[0]") -lt 24) {throw 'Install Node.js 24 or newer'}
  if ($Action -eq 'update') {
    & node server/updater.mjs
    if ($LASTEXITCODE -ne 0) {throw 'Update failed. Existing process left running.'}
    Stop-BoardProcess
  }
  Start-BoardProcess
} catch {
  Add-Content -LiteralPath (Join-Path $root 'data\launcher.log') -Value "$(Get-Date) $_"
  if (!$Silent) {(New-Object -ComObject WScript.Shell).Popup($_.ToString(),0,'Goose Board',16) | Out-Null}
  exit 1
}
