$projectRoot = Split-Path -Parent $PSScriptRoot
$ErrorActionPreference = 'Stop'
if (Get-NetTCPConnection -LocalPort 4317 -State Listen -ErrorAction SilentlyContinue) { exit 0 }
$serviceNode = if ($env:CODEX_NODE_PATH) { $env:CODEX_NODE_PATH } else { (Get-Command node.exe -ErrorAction Stop).Source }
$outLog = Join-Path $projectRoot '.relay-data\service-background-out.log'
$errorLog = Join-Path $projectRoot '.relay-data\service-background-error.log'
$serviceArgument = '"' + (Join-Path $projectRoot 'start.mjs') + '"'
$serviceProcess = Start-Process -FilePath $serviceNode -ArgumentList $serviceArgument -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput $outLog -RedirectStandardError $errorLog -PassThru
$serviceProcess.WaitForExit()
exit $serviceProcess.ExitCode