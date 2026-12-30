param([switch]$OpenBrowser)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$baseUrl = 'http://127.0.0.1:4317'
$healthUrl = "$baseUrl/api/health"

function Test-RelayHealthy {
  try {
    $res = Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 2
    return $res.StatusCode -eq 200
  } catch {
    return $false
  }
}

$mutex = New-Object System.Threading.Mutex($false, 'Local\CodexRemote.SilentLauncher.4317')
$locked = $false
try {
  try { $locked = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $locked = $true }
  if (-not $locked) { exit 0 }

  if (-not (Test-RelayHealthy)) {
    $listening = Get-NetTCPConnection -LocalPort 4317 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $listening) {
      $nodeExe = if ($env:CODEX_NODE_PATH) { $env:CODEX_NODE_PATH } else { (Get-Command node.exe -ErrorAction Stop).Source }
      $entry = Join-Path $projectRoot 'start.mjs'
      Start-Process -FilePath $nodeExe -ArgumentList ('"' + $entry + '"') -WorkingDirectory $projectRoot -WindowStyle Hidden | Out-Null
    }
    $deadline = [DateTime]::UtcNow.AddSeconds(20)
    do {
      if (Test-RelayHealthy) { break }
      Start-Sleep -Milliseconds 300
    } while ([DateTime]::UtcNow -lt $deadline)
    if (-not (Test-RelayHealthy)) {
      throw 'CodexRemote 后台未能在 20 秒内就绪（端口 4317）。'
    }
  }

  if ($OpenBrowser) {
    Start-Process -FilePath "$baseUrl/"
  }
} catch {
  if ($OpenBrowser) {
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'CodexRemote')
  }
  exit 1
} finally {
  if ($locked) { $mutex.ReleaseMutex() }
  $mutex.Dispose()
}