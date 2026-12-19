$ErrorActionPreference = 'Stop'

$nodeExecutable = Join-Path $env:LOCALAPPDATA 'LumaByte\tools\node-v24.24.0-win-x64\node.exe'
$task = Get-ScheduledTask -TaskName 'LumaByte' -TaskPath '\' -ErrorAction SilentlyContinue
if ($task -and $task.State -eq 'Running') {
    throw 'Stop the LumaByte task through scripts/lumabyte.ps1 before preparing a state rollback.'
}

$listener = Get-NetTCPConnection -State Listen -LocalPort 4780 -ErrorAction SilentlyContinue
if ($listener) {
    throw 'Port 4780 is active; no state files were changed.'
}
if (-not (Test-Path -LiteralPath $nodeExecutable -PathType Leaf)) {
    throw 'The portable Node.js 24 runtime is unavailable.'
}

$rollbackScript = Join-Path $PSScriptRoot 'rollback-state-v3.mjs'
& $nodeExecutable $rollbackScript
if ($LASTEXITCODE -ne 0) {
    throw 'The Stage 7-compatible state rollback preparation failed.'
}
