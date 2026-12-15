$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$managementPath = Join-Path $root 'scripts\lumabyte.ps1'
$launcherPath = Join-Path $root 'scripts\start-lumabyte.ps1'
$management = Get-Content -LiteralPath $managementPath -Raw
$launcher = Get-Content -LiteralPath $launcherPath -Raw

function Assert-Management([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

foreach ($requiredAction in @('Install', 'Remove', 'Start', 'Stop', 'Restart', 'Status')) {
    Assert-Management ($management.Contains("'$requiredAction'")) "Missing task action: $requiredAction"
}

Assert-Management ($management.Contains('node-v24.24.0-win-x64\node.exe')) 'The task must use the portable Node.js installation.'
Assert-Management ($management.Contains('dist\src\server\index.js')) 'The task must use the compiled backend entry point.'
Assert-Management ($management.Contains('New-ScheduledTaskTrigger -AtStartup')) 'Startup trigger support is missing.'
Assert-Management ($management.Contains('New-ScheduledTaskTrigger -AtLogOn')) 'Logon trigger fallback is missing.'
Assert-Management ($management.Contains('-LogonType $LogonType -RunLevel Limited')) 'The task must run with limited privileges.'
Assert-Management ($management.Contains('-MultipleInstances IgnoreNew')) 'Duplicate task instances must be ignored.'
Assert-Management ($management.Contains('-RestartCount 3')) 'The task must configure three restarts.'
Assert-Management ($management.Contains('-RestartInterval (New-TimeSpan -Minutes 1)')) 'The task restart interval must be one minute.'
Assert-Management ($management.Contains('-AllowStartIfOnBatteries -DontStopIfGoingOnBatteries')) 'Battery operation must be enabled.'
Assert-Management ($management.Contains('Test-OwnedTask')) 'Task removal must verify ownership.'
Assert-Management ($launcher.Contains('-WindowStyle Hidden -PassThru -Wait')) 'The launcher must wait for a hidden Node process.'
Assert-Management ($launcher.Contains('$process.ExitCode')) 'The launcher must propagate the backend exit code.'
Assert-Management (-not $management.Contains('S4U')) 'S4U must not be used for DPAPI credentials.'
Assert-Management (-not $launcher.Contains('SetEnvironmentVariable')) 'The launcher must not change global environment settings.'

$statusOutput = & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $managementPath -Action Status
Assert-Management ($LASTEXITCODE -eq 0) 'The non-mutating Status action failed.'
$status = $statusOutput | ConvertFrom-Json
Assert-Management ($status.port -eq 4780) 'Status must report the production loopback port.'
Assert-Management ($null -ne $status.taskState) 'Status must report scheduled task state.'
Assert-Management ($status.logDirectory -match 'LumaByte\\production\\logs$') 'Status must report the production log directory.'

Write-Output 'Management script checks passed; no task was installed or removed.'
