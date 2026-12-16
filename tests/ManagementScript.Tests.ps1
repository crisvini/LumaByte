$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$managementPath = Join-Path $root 'scripts\lumabyte.ps1'
$management = Get-Content -LiteralPath $managementPath -Raw

function Assert-Management([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

foreach ($requiredAction in @('Install', 'Reconfigure', 'Remove', 'Start', 'Stop', 'Restart', 'Status')) {
    Assert-Management ($management.Contains("'$requiredAction'")) "Missing task action: $requiredAction"
}

Assert-Management ($management.Contains('node-v24.24.0-win-x64\node.exe')) 'The task must use the portable Node.js installation.'
Assert-Management ($management.Contains('dist\src\server\index.js')) 'The manager must require the compiled backend entry point.'
Assert-Management ($management.Contains('run-server.ts')) 'The task must use the TypeScript server launcher.'
Assert-Management ($management.Contains('New-ScheduledTaskAction -Execute $nodePath')) 'Task Scheduler must own the Node.js backend process directly.'
Assert-Management ($management.Contains('New-ScheduledTaskTrigger -AtLogOn -User $user')) 'Background startup must use the same account AtLogon trigger.'
Assert-Management ($management.Contains('-LogonType Password -RunLevel Limited')) 'The principal must use Password logon with limited privileges.'
Assert-Management ($management.Contains('-User ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -Password $password')) 'Task Scheduler must receive the current account password for secure task storage.'
Assert-Management ($management.Contains('Read-Host -Prompt') -and $management.Contains('-AsSecureString')) 'The password must be requested through the hidden PowerShell console prompt.'
Assert-Management (-not $management.Contains('Get-Credential')) 'The manager must not open a separate credential window.'
Assert-Management ($management.Contains('SecureStringToBSTR') -and $management.Contains('ZeroFreeBSTR')) 'Temporary plaintext password memory must be cleared immediately after registration.'
Assert-Management ($management.Contains('Export-ScheduledTask') -and $management.Contains('-Xml $TaskXml -Force')) 'Migration failures must be able to restore the prior task definition from memory.'
Assert-Management ($management.Contains('RunOnlyIfLoggedOn')) 'Status and validation must check whether the task requires an interactive logon.'
Assert-Management (-not $management.Contains('New-ScheduledTaskTrigger -AtStartup')) 'The task must use AtLogon, not AtStartup.'
Assert-Management (-not $management.Contains("'Interactive'")) 'There must be no interactive-token registration path.'
Assert-Management (-not $management.Contains('S4U')) 'S4U must not be used for DPAPI-backed credentials.'
Assert-Management ($management.Contains('-MultipleInstances IgnoreNew')) 'Duplicate task instances must be ignored.'
Assert-Management ($management.Contains('-RestartCount 3')) 'The task must configure three restarts.'
Assert-Management ($management.Contains('-RestartInterval (New-TimeSpan -Minutes 1)')) 'The task restart interval must be one minute.'
Assert-Management ($management.Contains('-AllowStartIfOnBatteries -DontStopIfGoingOnBatteries')) 'Battery operation must be enabled.'
Assert-Management ($management.Contains('GetRunningTasks(0)')) 'Task process ownership must come from Task Scheduler running-instance metadata.'
Assert-Management ($management.Contains('EnginePID')) 'The task manager must verify Task Scheduler process ownership.'
Assert-Management ($management.Contains('Get-LumaByteListenerProcessIds')) 'The manager must verify the port owner before accepting health.'
Assert-Management ($management.Contains('Wait-LumaByteDeviceReadiness')) 'Migration must check both devices using read-only state.'
Assert-Management ($management.Contains('Task Scheduler could not register the background task')) 'Registration errors must be reported without fallback.'
Assert-Management ($management.Contains('no interactive fallback was created')) 'Registration failures must explicitly report the absent fallback.'
Assert-Management ($management.Contains('Test-OwnedTask')) 'Removal and migration must verify task ownership.'
Assert-Management ($management.Contains('Stop-ScheduledTask')) 'Task stop must use Task Scheduler rather than terminating a process by PID.'
Assert-Management ($management.Contains('NamedPipeClientStream')) 'Background stop must request graceful application shutdown through the local management pipe.'
Assert-Management (-not $management.Contains('-LogonType Interactive')) 'No registration path may create an interactive task.'
Assert-Management (-not $management.Contains('Stop-Process')) 'The manager must not terminate processes by name or PID.'
Assert-Management (-not $management.Contains('taskkill')) 'The manager must not terminate processes by name or PID.'

$parseErrors = $null
$tokens = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($managementPath, [ref]$tokens, [ref]$parseErrors)
Assert-Management ($parseErrors.Count -eq 0) 'Management script must parse.'

# Configuration checks must stay read-only; Status must not register or rewrite a task.
$scriptFunctionNames = @('Test-CurrentTaskAction', 'Get-TaskTriggerName', 'Test-BackgroundTask', 'Get-LumaByteExceptionDiagnostic')
foreach ($functionName in $scriptFunctionNames) {
    $scriptFunction = $ast.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $functionName }, $true)
    Assert-Management ($null -ne $scriptFunction) "The task configuration check is missing: $functionName"
    Invoke-Expression $scriptFunction.Extent.Text
}
$projectRoot = 'C:\LumaByte-test'
$serverLauncher = Join-Path $projectRoot 'scripts\run-server.ts'
$global:managementTestCredentialCalls = 0
$global:managementTestTaskRegistrationCalls = 0
$global:managementTestExpectedLauncher = $serverLauncher
function Test-OwnedTask($Task) { return $true }
function Get-TaskLauncherPath($Task) { return $global:managementTestExpectedLauncher }
function Get-LumaByteCredential { $global:managementTestCredentialCalls++; throw 'A read-only check requested a credential.' }
function Register-LumaByteBackgroundTask([Security.SecureString]$SecurePassword) { $global:managementTestTaskRegistrationCalls++ }
$readOnlyTask = [pscustomobject]@{
    Actions = @([pscustomobject]@{ WorkingDirectory = $projectRoot })
    Principal = [pscustomobject]@{ LogonType = 'Password' }
    Triggers = @([pscustomobject]@{ CimClass = [pscustomobject]@{ CimClassName = 'MSFT_TaskLogonTrigger' } })
    Settings = [pscustomobject]@{ RunOnlyIfLoggedOn = $false }
}
Assert-Management (Test-BackgroundTask $readOnlyTask) 'The valid background task should pass a read-only configuration check.'
Assert-Management ($global:managementTestCredentialCalls -eq 0 -and $global:managementTestTaskRegistrationCalls -eq 0) 'A task configuration check must not prompt for a credential or modify Task Scheduler.'

$sendFunction = $ast.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Send-LumaByteGracefulStopRequest' }, $true)
Assert-Management ($null -ne $sendFunction) 'The graceful stop channel client is missing.'
Invoke-Expression $sendFunction.Extent.Text
$failedConnectProcessId = 120000000 + (Get-Random -Minimum 1 -Maximum 70000000)
$connectFailure = $null
try { Send-LumaByteGracefulStopRequest $failedConnectProcessId }
catch { $connectFailure = $_.Exception }
Assert-Management ($connectFailure -and $connectFailure.InnerException -and $connectFailure.Message -match 'Original failure: [A-Za-z]+ \(0x[0-9A-Fa-f]{8}\):') 'A failed pipe connection must retain the original exception type and HRESULT.'

$deniedConnectProcessId = 120000000 + (Get-Random -Minimum 1 -Maximum 70000000)
$deniedPipeSecurity = [System.IO.Pipes.PipeSecurity]::new()
$deniedPipeSecurity.SetAccessRuleProtection($true, $false)
$guestSid = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-546')
$deniedPipeSecurity.AddAccessRule([System.IO.Pipes.PipeAccessRule]::new($guestSid, [System.IO.Pipes.PipeAccessRights]::ReadWrite, [Security.AccessControl.AccessControlType]::Allow))
$deniedPipe = [System.IO.Pipes.NamedPipeServerStream]::new("LumaByte-$deniedConnectProcessId", [System.IO.Pipes.PipeDirection]::InOut, 1, [System.IO.Pipes.PipeTransmissionMode]::Byte, [System.IO.Pipes.PipeOptions]::Asynchronous, 1024, 1024, $deniedPipeSecurity, [System.IO.HandleInheritability]::None)
try {
    $accessDenied = $null
    try { Send-LumaByteGracefulStopRequest $deniedConnectProcessId }
    catch { $accessDenied = $_.Exception }
    Assert-Management ($accessDenied -and $accessDenied.Message -match 'Original failure: UnauthorizedAccessException \(0x80070005\):') 'An access-denied pipe connection must preserve its UnauthorizedAccessException and HRESULT.'
}
finally { $deniedPipe.Dispose() }

$timeoutProcessId = 120000000 + (Get-Random -Minimum 1 -Maximum 70000000)
Add-Type -TypeDefinition @'
using System;
using System.IO.Pipes;
using System.Threading;
using System.Threading.Tasks;
public static class LumaByteManagementTestPipeAcceptor
{
    public static Task AcceptWithoutReply(string name)
    {
        return Task.Run(() => {
            using (var server = new NamedPipeServerStream(name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.None))
            {
                server.WaitForConnection();
                var request = new byte[16];
                server.Read(request, 0, request.Length);
                Thread.Sleep(7000);
            }
        });
    }
}
'@
$accept = [LumaByteManagementTestPipeAcceptor]::AcceptWithoutReply("LumaByte-$timeoutProcessId")
$timeoutFailure = $null
try { Send-LumaByteGracefulStopRequest $timeoutProcessId }
catch { $timeoutFailure = $_.Exception }
Assert-Management ($timeoutFailure -and $timeoutFailure.Message -match 'Original failure: [A-Za-z]+ \(0x[0-9A-Fa-f]{8}\): .*did not acknowledge') 'A pipe reply timeout must retain its original timeout exception.'
$accept.Wait(10000) | Out-Null

$reconfigure = $ast.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Invoke-LumaByteReconfigure' }, $true)
Assert-Management ($null -ne $reconfigure) 'The safe migration procedure is missing.'
$reconfigureText = $reconfigure.Extent.Text
$migrationSteps = @(
    'Assert-ExistingServiceReady',
    'Export-ScheduledTask',
    'Get-LumaByteCredential',
    'Disable-ScheduledTask',
    'Stop-LumaByteTask',
    'Unregister-ScheduledTask',
    'Register-LumaByteBackgroundTask',
    'Start-ScheduledTask',
    'Wait-LumaByteHealth',
    'Wait-LumaByteDeviceReadiness',
    'Get-LumaByteTaskProcessId',
    'Get-LumaByteListenerProcessIds'
)
$previousOffset = -1
foreach ($step in $migrationSteps) {
    $offset = $reconfigureText.IndexOf($step, $previousOffset + 1, [StringComparison]::Ordinal)
    Assert-Management ($offset -gt $previousOffset) "Migration order is missing or incorrect at: $step"
    $previousOffset = $offset
}

$statusOutput = & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $managementPath -Action Status
Assert-Management ($LASTEXITCODE -eq 0) 'The non-mutating Status action failed.'
$status = $statusOutput | ConvertFrom-Json
Assert-Management ($status.port -eq 4780) 'Status must report the production loopback port.'
Assert-Management ($null -ne $status.taskState) 'Status must report scheduled task state.'
Assert-Management ($status.logDirectory -match 'LumaByte\\production\\logs$') 'Status must report the production log directory.'
Assert-Management ($null -ne $status.backgroundConfigured) 'Status must report the background configuration state.'
Assert-Management ($null -ne $status.taskOwnsListener) 'Status must report process ownership of the listener.'
Assert-Management ($status.runWhetherUserIsLoggedOn -eq $status.backgroundConfigured) 'Status must report whether the task can run while the user is signed out.'

# Exercise bounded health startup checks without mutating the installed task.
$waitHealth = $ast.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Wait-LumaByteHealth' }, $true)
Invoke-Expression $waitHealth.Extent.Text
$port = 4780
$global:managementTestHealthChecks = 0
function Get-LumaByteHealth {
    $global:managementTestHealthChecks++
    if ($global:managementTestHealthChecks -eq 1) { return $null }
    return @{ service = 'LumaByte'; status = 'ok'; host = '127.0.0.1'; port = 4780 }
}
function Get-LumaByteTaskProcessId { return 42 }
function Get-LumaByteListenerProcessIds { return @(42) }
function Start-Sleep { }
$result = Wait-LumaByteHealth -TimeoutSeconds 1
Assert-Management ($result.status -eq 'ok') 'Startup must wait for a matching task-owned process and listener.'

function Get-LumaByteHealth { return @{ service = 'LumaByte'; status = 'ok'; host = '127.0.0.1'; port = 4780 } }
function Get-LumaByteListenerProcessIds { return @(99) }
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

# Mock task registration to verify Password/AtLogon and fail-closed behavior.
$global:managementTestMockTask = $null
$global:managementTestRegistrationCalls = 0
$global:managementTestRegistrationShouldFail = $false
$global:managementTestPromptCalls = 0
$global:managementTestPromptShouldCancel = $false
$global:managementTestSecurePassword = $null
$global:managementTestDisableCalls = 0
$global:managementTestUnregisterCalls = 0
$global:managementTestRestoreCalls = 0
$global:managementTestRestoreTask = $null
$global:managementTestRestoreUser = $null
$global:managementTestRestorePassword = $null
function Get-ScheduledTask {
    param([string]$TaskName, [string]$TaskPath, [string]$ErrorAction)
    if ($global:managementTestMockTask) { return $global:managementTestMockTask }
    Write-Error -Message 'Mock task not found' -Category ObjectNotFound -ErrorAction Stop
}
function Read-Host {
    param([string]$Prompt, [switch]$AsSecureString, [string]$ErrorAction)
    $global:managementTestPromptCalls++
    if (-not $AsSecureString) { throw 'The password prompt was not secure.' }
    if ($global:managementTestPromptShouldCancel) { return $null }
    $testMaterial = [guid]::NewGuid().ToString()
    $global:managementTestSecurePassword = ConvertTo-SecureString -String $testMaterial -AsPlainText -Force
    return $global:managementTestSecurePassword
}
function Export-ScheduledTask {
    param([string]$TaskName, [string]$TaskPath, [string]$ErrorAction)
    return '<Task><RegistrationInfo><Description>LumaByte test backup</Description></RegistrationInfo></Task>'
}
function Disable-ScheduledTask {
    param([string]$TaskName, [string]$TaskPath, [string]$ErrorAction)
    $global:managementTestDisableCalls++
    $global:managementTestMockTask.State = 'Disabled'
    return $global:managementTestMockTask
}
function Unregister-ScheduledTask {
    param([string]$TaskName, [string]$TaskPath, [switch]$Confirm, [string]$ErrorAction)
    $global:managementTestUnregisterCalls++
    $global:managementTestMockTask = $null
}
function New-ScheduledTaskAction {
    param([string]$Execute, [string]$Argument, [string]$WorkingDirectory)
    return [pscustomobject]@{ Execute = $Execute; Arguments = $Argument; WorkingDirectory = $WorkingDirectory }
}
function New-ScheduledTaskTrigger {
    param([switch]$AtLogOn, [string]$User)
    return [pscustomobject]@{ CimClass = [pscustomobject]@{ CimClassName = 'MSFT_TaskLogonTrigger' }; User = $User }
}
function New-ScheduledTaskPrincipal {
    param([string]$UserId, [string]$LogonType, [string]$RunLevel)
    return [pscustomobject]@{ UserId = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value; LogonType = $LogonType; RunLevel = $RunLevel }
}
function New-ScheduledTaskSettingsSet {
    param([string]$MultipleInstances, [TimeSpan]$ExecutionTimeLimit, [int]$RestartCount, [TimeSpan]$RestartInterval, [switch]$AllowStartIfOnBatteries, [switch]$DontStopIfGoingOnBatteries, [switch]$StartWhenAvailable)
    return [pscustomobject]@{ RunOnlyIfLoggedOn = $false; MultipleInstances = $MultipleInstances; RestartCount = $RestartCount; RestartInterval = $RestartInterval }
}
function New-ScheduledTask {
    param($Action, $Trigger, $Principal, $Settings, [string]$Description)
    return [pscustomobject]@{
        Description = $Description
        Actions = @($Action)
        Triggers = @($Trigger)
        Principal = $Principal
        Settings = $Settings
        State = 'Ready'
    }
}
function Register-ScheduledTask {
    param([string]$TaskName, [string]$TaskPath, $InputObject, [string]$Xml, [switch]$Force, [string]$User, [string]$Password, [string]$ErrorAction)
    if ($Xml) {
        $global:managementTestRestoreCalls++
        $global:managementTestRestoreUser = $User
        $global:managementTestRestorePassword = $Password
        $global:managementTestMockTask = $global:managementTestRestoreTask
        return
    }
    $global:managementTestRegistrationCalls++
    if ($global:managementTestRegistrationShouldFail) { throw 'Synthetic Task Scheduler registration failure' }
    $global:managementTestMockTask = $InputObject
}
function Get-LumaByteTaskProcessId { return $null }
function Get-LumaByteListenerProcessIds { return @() }
function Get-NetTCPConnection {
    param([string]$State, [int]$LocalPort, [string]$ErrorAction)
    return @()
}

$installed = & $managementPath -Action Install
Assert-Management ($installed -eq 'InstalledBackground') 'Install must create a Password/AtLogon task.'
Assert-Management ($global:managementTestRegistrationCalls -eq 1) "Install must make one Task Scheduler registration call; observed $global:managementTestRegistrationCalls."
Assert-Management ($global:managementTestPromptCalls -eq 1) 'Install must use one local secure credential prompt.'
Assert-Management ($global:managementTestMockTask.Principal.LogonType -eq 'Password') 'The registered task principal must use Password logon.'
Assert-Management ($global:managementTestMockTask.Triggers[0].CimClass.CimClassName -eq 'MSFT_TaskLogonTrigger') 'The registered task trigger must be AtLogon.'
Assert-Management (-not $global:managementTestMockTask.Settings.RunOnlyIfLoggedOn) 'The registered task must run whether the user is logged on or not.'

$global:managementTestMockTask = $null
$global:managementTestRegistrationCalls = 0
$global:managementTestPromptCalls = 0
$global:managementTestRegistrationShouldFail = $true
$registrationFailed = $false
try { & $managementPath -Action Install | Out-Null }
catch { $registrationFailed = $_.Exception.Message -match 'no interactive fallback' }
Assert-Management $registrationFailed 'A background registration failure must be reported.'
Assert-Management ($global:managementTestRegistrationCalls -eq 1) 'A background registration failure must not attempt another logon type.'
Assert-Management ($global:managementTestPromptCalls -eq 1) 'The failed registration must come from one local prompt.'

$global:managementTestRegistrationCalls = 0
$global:managementTestPromptCalls = 0
$global:managementTestRegistrationShouldFail = $false
$global:managementTestPromptShouldCancel = $true
$promptCanceled = $false
try { & $managementPath -Action Install | Out-Null }
catch { $promptCanceled = $_.Exception.Message -match 'credential prompt was canceled' }
Assert-Management $promptCanceled 'Canceling the password prompt must be reported.'
Assert-Management ($global:managementTestRegistrationCalls -eq 0) 'Canceling the password prompt must leave Task Scheduler unchanged.'

$legacyNodePath = Join-Path $env:LOCALAPPDATA 'LumaByte\tools\node-v24.24.0-win-x64\node.exe'
$legacyLauncher = Join-Path $root 'scripts\run-server.ts'
$legacyTask = [pscustomobject]@{
    Description = 'LumaByte local backend managed by scripts/lumabyte.ps1'
    Actions = @([pscustomobject]@{ Execute = $legacyNodePath; Arguments = ('"' + $legacyLauncher + '" production'); WorkingDirectory = $root })
    Principal = [pscustomobject]@{ UserId = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value; LogonType = 'InteractiveToken' }
    Triggers = @([pscustomobject]@{ CimClass = [pscustomobject]@{ CimClassName = 'MSFT_TaskLogonTrigger' } })
    Settings = [pscustomobject]@{ RunOnlyIfLoggedOn = $true }
    State = 'Ready'
}
$global:managementTestMockTask = $legacyTask
$global:managementTestRestoreTask = [pscustomobject]@{
    Description = $legacyTask.Description
    Actions = $legacyTask.Actions
    Principal = $legacyTask.Principal
    Triggers = $legacyTask.Triggers
    Settings = $legacyTask.Settings
    State = 'Ready'
}
$global:managementTestPromptCalls = 0
$global:managementTestDisableCalls = 0
$global:managementTestUnregisterCalls = 0
$global:managementTestRegistrationCalls = 0
$global:managementTestPromptShouldCancel = $true
$promptCanceled = $false
$migrationCancelError = ''
try { & $managementPath -Action Reconfigure | Out-Null }
catch { $migrationCancelError = $_.Exception.Message; $promptCanceled = $migrationCancelError -match 'credential prompt was canceled' }
Assert-Management $promptCanceled "Canceling migration must be reported. Observed: $migrationCancelError"
Assert-Management ($global:managementTestMockTask -eq $legacyTask -and $legacyTask.State -eq 'Ready') 'Canceling migration must leave the existing task unchanged.'
Assert-Management ($global:managementTestDisableCalls -eq 0 -and $global:managementTestUnregisterCalls -eq 0 -and $global:managementTestRegistrationCalls -eq 0) 'Canceling migration must not modify or replace the existing task.'

$restoreFunctionNames = @('Get-LumaByteTask', 'Get-CurrentUserSid', 'ConvertTo-AccountSid', 'Get-TaskLauncherPath', 'Test-OwnedTask', 'Restore-LumaByteTaskDefinition')
$taskName = 'LumaByte'
$taskPath = '\'
$taskDescription = 'LumaByte local backend managed by scripts/lumabyte.ps1'
$projectRoot = $root
$serverLauncher = Join-Path $root 'scripts\run-server.ts'
$nodePath = Join-Path $env:LOCALAPPDATA 'LumaByte\tools\node-v24.24.0-win-x64\node.exe'
foreach ($functionName in $restoreFunctionNames) {
    $restoreFunction = $ast.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $functionName }, $true)
    Assert-Management ($null -ne $restoreFunction) "The task recovery dependency is missing: $functionName"
    Invoke-Expression $restoreFunction.Extent.Text
}
$legacyLauncher = Join-Path $root 'scripts\run-server.ts'
$global:managementTestRestoreTask = [pscustomobject]@{
    Description = 'LumaByte local backend managed by scripts/lumabyte.ps1'
    Actions = @([pscustomobject]@{ Execute = $legacyNodePath; Arguments = ('"' + $legacyLauncher + '" production'); WorkingDirectory = $root })
    Principal = [pscustomobject]@{ UserId = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value; LogonType = 'Password' }
    Triggers = @([pscustomobject]@{ CimClass = [pscustomobject]@{ CimClassName = 'MSFT_TaskLogonTrigger' } })
    Settings = [pscustomobject]@{ RunOnlyIfLoggedOn = $false }
    State = 'Ready'
}
$global:managementTestMockTask = $null
$global:managementTestRestoreCalls = 0
$global:managementTestRestoreUser = $null
$global:managementTestRestorePassword = $null
$expectedFixturePassword = [guid]::NewGuid().ToString('N')
$fixtureSecurePassword = ConvertTo-SecureString -String $expectedFixturePassword -AsPlainText -Force
$passwordTaskXml = '<Task xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task"><Principals><Principal id="Author"><UserId>' + [Security.Principal.WindowsIdentity]::GetCurrent().User.Value + '</UserId><LogonType>Password</LogonType></Principal></Principals></Task>'
try {
    Restore-LumaByteTaskDefinition $passwordTaskXml $false $fixtureSecurePassword
}
finally {
    $fixtureSecurePassword.Dispose()
}
Assert-Management ($global:managementTestRestoreCalls -eq 1) 'Password task recovery must register the preserved XML definition.'
Assert-Management ($global:managementTestRestoreUser -eq [Security.Principal.WindowsIdentity]::GetCurrent().Name) 'Password task recovery must use the current task owner account.'
Assert-Management ($global:managementTestRestorePassword -eq $expectedFixturePassword) 'Password task recovery must supply the locally held credential to Task Scheduler.'

# Exercise the migration rollback orchestration with Task Scheduler commands mocked.
$projectRoot = $root
$serverLauncher = Join-Path $root 'scripts\run-server.ts'
$entryPoint = Join-Path $root 'dist\src\server\index.js'
$nodePath = Join-Path $env:LOCALAPPDATA 'LumaByte\tools\node-v24.24.0-win-x64\node.exe'
$taskName = 'LumaByte'
$taskPath = '\'
$taskDescription = 'LumaByte local backend managed by scripts/lumabyte.ps1'
$rollbackFunctionNames = @(
    'Assert-LumaBytePrerequisites', 'Assert-ExistingServiceReady', 'Wait-LumaByteTaskStopped',
    'Send-LumaByteGracefulStopRequest', 'Stop-LumaByteTask', 'Get-LumaByteExceptionDiagnostic',
    'Invoke-LumaByteReconfigure', 'Get-LumaByteTask', 'Get-CurrentUserSid', 'ConvertTo-AccountSid',
    'Get-TaskLauncherPath', 'Test-OwnedTask', 'Test-CurrentTaskAction', 'Get-TaskTriggerName',
    'Test-BackgroundTask', 'Get-LumaByteCredential', 'Restore-LumaByteTaskDefinition'
)
foreach ($functionName in $rollbackFunctionNames) {
    $rollbackFunction = $ast.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $functionName }, $true)
    Assert-Management ($null -ne $rollbackFunction) "The migration rollback dependency is missing: $functionName"
    Invoke-Expression $rollbackFunction.Extent.Text
}
$previousCheckout = Join-Path $root '.worktrees\phase-7-stabilization'
$previousLauncher = Join-Path $previousCheckout 'scripts\run-server.ts'
$previousTask = [pscustomobject]@{
    Description = $taskDescription
    Actions = @([pscustomobject]@{ Execute = $nodePath; Arguments = ('"' + $previousLauncher + '" production'); WorkingDirectory = $previousCheckout })
    Principal = [pscustomobject]@{ UserId = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value; LogonType = 'Password' }
    Triggers = @([pscustomobject]@{ CimClass = [pscustomobject]@{ CimClassName = 'MSFT_TaskLogonTrigger' } })
    Settings = [pscustomobject]@{ RunOnlyIfLoggedOn = $false }
    State = 'Running'
}
$global:managementTestRestoreTask = [pscustomobject]@{
    Description = $previousTask.Description
    Actions = $previousTask.Actions
    Principal = $previousTask.Principal
    Triggers = $previousTask.Triggers
    Settings = $previousTask.Settings
    State = 'Ready'
}
$global:managementTestMockTask = $previousTask
$global:managementTestRestoreCalls = 0
$global:managementTestRestoreUser = $null
$global:managementTestRestorePassword = $null
$global:managementTestDisableCalls = 0
$global:managementTestUnregisterCalls = 0
$global:managementTestRegistrationCalls = 0
$global:managementTestExportXml = '<Task><Principals><Principal><LogonType>Password</LogonType></Principal></Principals></Task>'
$global:managementTestPromptShouldCancel = $false
function Export-ScheduledTask { return $global:managementTestExportXml }
$global:managementTestProcessIdIndex = 0
$global:managementTestProcessIds = [object[]]::new(3)
$rollbackProcessId = 120000000 + (Get-Random -Minimum 1 -Maximum 70000000)
$global:managementTestProcessIds[0] = $rollbackProcessId
$global:managementTestProcessIds[1] = $null
$global:managementTestProcessIds[2] = 4242
function Get-LumaByteTaskProcessId {
    $index = $global:managementTestProcessIdIndex
    $global:managementTestProcessIdIndex++
    if ($index -lt $global:managementTestProcessIds.Length) { return $global:managementTestProcessIds[$index] }
    return 4242
}
$global:managementTestListenerIndex = 0
function Get-LumaByteListenerProcessIds {
    $index = $global:managementTestListenerIndex
    $global:managementTestListenerIndex++
    if ($index -eq 0) { return @($rollbackProcessId) }
    if ($index -eq 1) { return @() }
    return @(4242)
}
function Wait-LumaByteHealth { return @{ service = 'LumaByte'; status = 'ok'; host = '127.0.0.1'; port = 4780 } }
function Wait-LumaByteDeviceReadiness { return 2 }
$global:managementTestStartCalls = 0
function Start-ScheduledTask {
    $global:managementTestStartCalls++
    $global:managementTestMockTask.State = 'Running'
}
$rollbackError = $null
try { Invoke-LumaByteReconfigure | Out-Null }
catch { $rollbackError = $_.Exception }
Assert-Management ($rollbackError -and $rollbackError.Message -match "failed during 'gracefully stop the existing task'.*Original failure: [A-Za-z]+ \(0x[0-9A-Fa-f]{8}\):") "A mocked migration failure must report its stage and original exception. Observed: $($rollbackError.Message)"
Assert-Management ($rollbackError.Message -match 'original LumaByte task definition was restored') 'A graceful-stop failure must restore the preserved Password task definition.'
Assert-Management ($global:managementTestDisableCalls -eq 1 -and $global:managementTestRestoreCalls -eq 1 -and $global:managementTestStartCalls -eq 1) 'Rollback must restore and restart the old task through mocked Task Scheduler operations.'
Assert-Management ($global:managementTestUnregisterCalls -eq 0 -and $global:managementTestRegistrationCalls -eq 0) 'A failure before the old task stops must not remove it or register a replacement.'
Assert-Management ($global:managementTestMockTask -eq $global:managementTestRestoreTask -and $global:managementTestMockTask.State -eq 'Running') 'The previous worktree task must be running after mocked rollback.'

Write-Output 'Management script checks passed; no installed task was changed.'
