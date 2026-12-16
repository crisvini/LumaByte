$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$managementPath = Join-Path $root 'scripts\lumabyte.ps1'
$management = Get-Content -LiteralPath $managementPath -Raw

function Assert-Management([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

foreach ($requiredAction in @('Install', 'Remove', 'Start', 'Stop', 'Restart', 'Status')) {
    Assert-Management ($management.Contains("'$requiredAction'")) "Missing task action: $requiredAction"
}

Assert-Management ($management.Contains('node-v24.24.0-win-x64\node.exe')) 'The task must use the portable Node.js installation.'
Assert-Management ($management.Contains('dist\src\server\index.js')) 'The task must use the compiled backend entry point.'
Assert-Management ($management.Contains('run-server.ts')) 'The task must use the TypeScript server launcher.'
Assert-Management ($management.Contains('New-ScheduledTaskAction -Execute $nodePath')) 'Task Scheduler must own the Node.js backend process directly.'
Assert-Management ($management.Contains("production'")) 'The task must select production mode.'
Assert-Management ($management.Contains('New-ScheduledTaskTrigger -AtStartup')) 'Startup trigger support is missing.'
Assert-Management ($management.Contains('New-ScheduledTaskTrigger -AtLogOn')) 'Logon trigger fallback is missing.'
Assert-Management ($management.Contains('-LogonType $LogonType -RunLevel Limited')) 'The task must run with limited privileges.'
Assert-Management ($management.Contains('-MultipleInstances IgnoreNew')) 'Duplicate task instances must be ignored.'
Assert-Management ($management.Contains('-RestartCount 3')) 'The task must configure three restarts.'
Assert-Management ($management.Contains('-RestartInterval (New-TimeSpan -Minutes 1)')) 'The task restart interval must be one minute.'
Assert-Management ($management.Contains('-AllowStartIfOnBatteries -DontStopIfGoingOnBatteries')) 'Battery operation must be enabled.'
Assert-Management ($management.Contains('Test-OwnedTask')) 'Task removal must verify ownership.'
Assert-Management (-not $management.Contains('S4U')) 'S4U must not be used for DPAPI credentials.'

$statusOutput = & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $managementPath -Action Status
Assert-Management ($LASTEXITCODE -eq 0) 'The non-mutating Status action failed.'
$status = $statusOutput | ConvertFrom-Json
Assert-Management ($status.port -eq 4780) 'Status must report the production loopback port.'
Assert-Management ($null -ne $status.taskState) 'Status must report scheduled task state.'
Assert-Management ($status.logDirectory -match 'LumaByte\\production\\logs$') 'Status must report the production log directory.'

$parseErrors = $null
$tokens = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($managementPath, [ref]$tokens, [ref]$parseErrors)
Assert-Management ($parseErrors.Count -eq 0) 'Management script must parse.'
$waitFunction = $ast.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Wait-LumaByteHealth' }, $true)
Invoke-Expression $waitFunction.Extent.Text
$port = 4780
$script:healthChecks = 0
function Get-LumaByteHealth {
    $script:healthChecks++
    if ($script:healthChecks -eq 1) { return $null }
    return @{ status = 'ok' }
}
function Test-PortListening { return $true }
function Start-Sleep { }
function Get-LumaByteTaskProcessId { return 42 }
function Get-LumaByteListenerProcessIds { return 42 }
$result = Wait-LumaByteHealth -TimeoutSeconds 1
Assert-Management ($result.status -eq 'ok') 'Startup must allow the owned server to listen before its health route is ready.'

function Get-LumaByteHealth { return @{ status = 'ok' } }
function Get-LumaByteListenerProcessIds { return 99 }
$wrongListenerRejected = $false
try { Wait-LumaByteHealth -TimeoutSeconds 1 | Out-Null }
catch { $wrongListenerRejected = $_.Exception.Message -match 'another local service' }
Assert-Management $wrongListenerRejected 'A healthy response from a different process must not confirm task startup.'

function Get-LumaByteTaskProcessId { return $null }
function Get-LumaByteTask { return @{ State = 'Ready' } }
function Get-ScheduledTaskInfo { return @{ LastRunTime = (Get-Date); LastTaskResult = 1 } }
$earlyExitRejected = $false
try { Wait-LumaByteHealth -TimeoutSeconds 1 -StartedAfter (Get-Date).AddSeconds(-3) | Out-Null }
catch { $earlyExitRejected = $_.Exception.Message -match 'stopped before startup' }
Assert-Management $earlyExitRejected 'A task that exits before observation must fail startup promptly.'

$script:startCalls = 0
function Get-ScheduledTask {
    return @{
        Description = 'LumaByte local backend managed by scripts/lumabyte.ps1'
        Actions = @(@{ Arguments = (Join-Path $root 'scripts\run-server.ts') })
        Principal = @{ UserId = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value }
        State = 'Ready'
    }
}
function Get-NetTCPConnection { return @{ LocalPort = 4780 } }
function Start-ScheduledTask { $script:startCalls++ }
$occupiedRejected = $false
try { & $managementPath -Action Start }
catch { $occupiedRejected = $_.Exception.Message -match 'already in use' }
Assert-Management $occupiedRejected 'Start must reject an occupied port before launching the task.'
Assert-Management ($script:startCalls -eq 0) 'Start must not launch the task when the port is occupied.'

$script:credentialPrompts = 0
function Get-ScheduledTask { throw 'Task absent' }
function Get-Credential { $script:credentialPrompts++; throw 'Credential prompt must not run' }
function New-ScheduledTaskTrigger { return @{} }
function New-ScheduledTaskAction { return @{} }
function New-ScheduledTaskPrincipal { return @{} }
function New-ScheduledTaskSettingsSet { return @{} }
function New-ScheduledTask { return @{} }
function Register-ScheduledTask { }
$installResult = & $managementPath -Action Install -InteractiveLogon
Assert-Management ($installResult -eq 'InstalledAtLogon') 'Interactive logon installation must use the logon fallback.'
Assert-Management ($script:credentialPrompts -eq 0) 'Interactive logon installation must not ask for a password.'

Write-Output 'Management script checks passed; no task was installed or removed.'
