param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('Install', 'Reconfigure', 'Remove', 'Start', 'Stop', 'Restart', 'Status')]
    [string]$Action
)

$ErrorActionPreference = 'Stop'
$taskName = 'LumaByte'
$taskPath = '\'
$taskDescription = 'LumaByte local backend managed by scripts/lumabyte.ps1'
$port = 4780
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$serverLauncher = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'run-server.ts'))
$localAppData = [Environment]::GetFolderPath('LocalApplicationData')
$nodePath = [System.IO.Path]::GetFullPath((Join-Path $localAppData 'LumaByte\tools\node-v24.24.0-win-x64\node.exe'))
$entryPoint = [System.IO.Path]::GetFullPath((Join-Path $projectRoot 'dist\src\server\index.js'))
$dataDirectory = Join-Path $localAppData 'LumaByte\production'
$logDirectory = Join-Path $dataDirectory 'logs'

function Get-LumaByteTask {
    try {
        return Get-ScheduledTask -TaskName $taskName -TaskPath $taskPath -ErrorAction Stop
    }
    catch {
        if ($_.CategoryInfo.Category -eq [System.Management.Automation.ErrorCategory]::ObjectNotFound) { return $null }
        throw 'The LumaByte scheduled task could not be inspected.'
    }
}

function Get-CurrentUserSid {
    return [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
}

function ConvertTo-AccountSid([string]$Account) {
    if ([string]::IsNullOrWhiteSpace($Account)) { return '' }
    if ($Account -match '^S-1-\d+-') { return $Account }
    try {
        return (New-Object Security.Principal.NTAccount($Account)).Translate([Security.Principal.SecurityIdentifier]).Value
    }
    catch {
        return ''
    }
}

function Get-TaskLauncherPath($Task) {
    if (-not $Task -or $Task.Actions.Count -ne 1) { return $null }
    $action = $Task.Actions[0]
    if ([string]$action.Execute -ine $nodePath) { return $null }
    $arguments = [string]$action.Arguments
    $match = [regex]::Match($arguments, '^"(?<launcher>.+\\scripts\\run-server\.ts)"\s+production$', [StringComparison]::OrdinalIgnoreCase)
    if (-not $match.Success) { return $null }

    try { $launcher = [System.IO.Path]::GetFullPath($match.Groups['launcher'].Value) }
    catch { return $null }
    $scriptsDirectory = Split-Path -Parent $launcher
    $root = Split-Path -Parent $scriptsDirectory
    if (-not (Test-Path -LiteralPath (Join-Path $scriptsDirectory 'lumabyte.ps1') -PathType Leaf)) { return $null }
    $packagePath = Join-Path $root 'package.json'
    if (-not (Test-Path -LiteralPath $packagePath -PathType Leaf)) { return $null }
    try {
        $package = Get-Content -LiteralPath $packagePath -Raw | ConvertFrom-Json
        if ($package.name -ne 'lumabyte') { return $null }
    }
    catch { return $null }
    return $launcher
}

function Test-OwnedTask($Task) {
    if (-not $Task -or $Task.Description -ne $taskDescription) { return $false }
    if (-not (Get-TaskLauncherPath $Task)) { return $false }
    $taskSid = ConvertTo-AccountSid ([string]$Task.Principal.UserId)
    return $taskSid -and $taskSid -eq (Get-CurrentUserSid)
}

function Test-CurrentTaskAction($Task) {
    if (-not (Test-OwnedTask $Task)) { return $false }
    $launcher = Get-TaskLauncherPath $Task
    return $launcher -and $launcher.Equals($serverLauncher, [StringComparison]::OrdinalIgnoreCase) -and
        [string]$Task.Actions[0].WorkingDirectory -ieq $projectRoot
}

function Get-TaskTriggerName($Task) {
    if (-not $Task -or $Task.Triggers.Count -eq 0) { return 'None' }
    $classNames = @($Task.Triggers | ForEach-Object { [string]$_.CimClass.CimClassName })
    if ($classNames -match 'Logon') { return 'AtLogon' }
    if ($classNames -match 'Boot') { return 'AtStartup' }
    return 'Other'
}

function Test-BackgroundTask($Task) {
    if (-not (Test-CurrentTaskAction $Task)) { return $false }
    if ([string]$Task.Principal.LogonType -ne 'Password') { return $false }
    if ((Get-TaskTriggerName $Task) -ne 'AtLogon') { return $false }
    if ([bool]$Task.Settings.RunOnlyIfLoggedOn) { return $false }
    return $true
}

function Get-LumaByteTaskProcessId {
    $scheduler = New-Object -ComObject 'Schedule.Service'
    $scheduler.Connect()
    $instances = @($scheduler.GetRunningTasks(0) | Where-Object { $_.Path -eq ($taskPath + $taskName) })
    if ($instances.Count -gt 1) { throw 'Multiple LumaByte task instances are running.' }
    if ($instances.Count -eq 1 -and $instances[0].EnginePID -gt 0) { return [int]$instances[0].EnginePID }
    return $null
}

function Get-LumaByteListenerProcessIds {
    try {
        return @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction Stop | Select-Object -ExpandProperty OwningProcess -Unique)
    }
    catch { return @() }
}

function Test-PortListening {
    return (Get-LumaByteListenerProcessIds).Count -gt 0
}

function Get-LumaByteHealth {
    try {
        $health = Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/v1/health" -Method Get -TimeoutSec 2
        if ($health.service -eq 'LumaByte') { return $health }
    }
    catch {
        $response = $_.Exception.Response
        if ($response -and [int]$response.StatusCode -eq 503) {
            try {
                $reader = New-Object System.IO.StreamReader($response.GetResponseStream())
                $body = $reader.ReadToEnd()
                $reader.Dispose()
                $health = ConvertFrom-Json -InputObject $body
                if ($health.service -eq 'LumaByte') { return $health }
            }
            catch { return $null }
        }
    }
    return $null
}

function Get-LumaByteState {
    try {
        $state = Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/v1/state" -Method Get -TimeoutSec 3
        if ($state.devices -is [array]) { return $state }
    }
    catch { }
    return $null
}

function Wait-LumaByteHealth([int]$TimeoutSeconds = 60, [datetime]$StartedAfter = [datetime]::MinValue) {
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    $observedTask = $false
    while ((Get-Date) -lt $deadline) {
        $taskProcessId = Get-LumaByteTaskProcessId
        if ($taskProcessId) { $observedTask = $true }
        elseif ($observedTask) { throw 'The LumaByte task stopped before startup completed.' }
        elseif ($StartedAfter -ne [datetime]::MinValue -and (Get-Date) -ge $StartedAfter.AddSeconds(2)) {
            $task = Get-LumaByteTask
            $info = Get-ScheduledTaskInfo -TaskName $taskName -TaskPath $taskPath -ErrorAction Stop
            if ($task -and $task.State -ne 'Running' -and $info.LastRunTime -ge $StartedAfter.AddSeconds(-1)) {
                throw 'The LumaByte task stopped before startup completed.'
            }
        }

        $listeners = @(Get-LumaByteListenerProcessIds)
        if ($listeners.Count -gt 0 -and (-not $taskProcessId -or @($listeners | Where-Object { $_ -ne $taskProcessId }).Count -gt 0)) {
            throw "Port $port is already in use by another local service."
        }
        if ($taskProcessId -and $listeners -contains $taskProcessId) {
            $health = Get-LumaByteHealth
            if ($health -and $health.status -eq 'ok' -and $health.host -eq '127.0.0.1' -and [int]$health.port -eq $port) { return $health }
            if ($health -and $health.status -eq 'degraded') { throw 'LumaByte started, but local storage is degraded.' }
        }
        Start-Sleep -Seconds 1
    }
    throw 'LumaByte health did not become available from the Task Scheduler-owned process before the timeout.'
}

function Wait-LumaByteDeviceReadiness([int]$TimeoutSeconds = 60) {
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        $health = Get-LumaByteHealth
        $state = Get-LumaByteState
        if ($health -and $health.status -eq 'ok' -and $health.storage.status -in @('ok', 'recovered') -and
            $health.devices.online -eq 2 -and $state -and $state.devices.Count -eq 2 -and
            @($state.devices | Where-Object { $_.availability -eq 'online' -and $null -ne $_.state }).Count -eq 2) {
            return 2
        }
        Start-Sleep -Seconds 1
    }
    throw 'The service is healthy, but both registered devices did not become available through read-only state checks.'
}

function Wait-LumaByteTaskStopped([int]$TimeoutSeconds = 30) {
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        $taskProcessId = Get-LumaByteTaskProcessId
        $listeners = @(Get-LumaByteListenerProcessIds)
        if ($listeners.Count -gt 0 -and (-not $taskProcessId -or @($listeners | Where-Object { $_ -ne $taskProcessId }).Count -gt 0)) {
            throw "Port $port is occupied by a process that is not owned by the LumaByte task; it was left untouched."
        }
        if (-not $taskProcessId -and $listeners.Count -eq 0) { return }
        Start-Sleep -Milliseconds 500
    }
    throw "LumaByte did not stop and release port $port before the timeout."
}

function Get-LumaByteExceptionDiagnostic([Exception]$Exception) {
    if (-not $Exception) { return 'UnknownException (0x80004005): no exception details were supplied.' }
    $depth = 0
    while ($Exception.InnerException -and $depth -lt 8) {
        $Exception = $Exception.InnerException
        $depth++
    }
    $type = $Exception.GetType().Name
    $hresult = '0x{0:X8}' -f ($Exception.HResult -band 0xffffffffL)
    $message = [string]$Exception.Message
    $message = [regex]::Replace($message, '(?i)\b(password|passphrase|credential|secret|local[_ -]?key|api[_ -]?key)\b\s*[:=]\s*[^\s,;]+', '$1=[redacted]')
    $message = [regex]::Replace($message, '[\r\n\t]+', ' ').Trim()
    if ($message.Length -gt 240) { $message = $message.Substring(0, 240) + '…' }
    if ([string]::IsNullOrWhiteSpace($message)) { $message = 'no exception message was supplied' }
    return "$type ($hresult): $message"
}

function Send-LumaByteGracefulStopRequest([int]$ProcessId) {
    $client = $null
    $reader = $null
    try {
        $client = [System.IO.Pipes.NamedPipeClientStream]::new('.', "LumaByte-$ProcessId", [System.IO.Pipes.PipeDirection]::InOut)
        $client.Connect(3000)
        $request = [System.Text.Encoding]::ASCII.GetBytes("STOP`n")
        $client.Write($request, 0, $request.Length)
        $client.Flush()
        $reader = [System.IO.StreamReader]::new($client, [System.Text.Encoding]::ASCII, $false, 1024, $true)
        $replyTask = $reader.ReadLineAsync()
        if (-not $replyTask.Wait(5000)) { throw 'The server did not acknowledge the graceful stop request.' }
        if ($replyTask.Result -ne 'OK') { throw 'The server rejected the graceful stop request.' }
    }
    catch {
        $originalFailure = $_.Exception
        $diagnostic = Get-LumaByteExceptionDiagnostic $originalFailure
        throw [InvalidOperationException]::new("The local graceful shutdown channel did not respond; the running task was left untouched. Original failure: $diagnostic", $originalFailure)
    }
    finally {
        if ($reader) { $reader.Dispose() }
        if ($client) { $client.Dispose() }
    }
}

function Assert-LumaByteCommandsIdle {
    $state = Get-LumaByteState
    if (-not $state -or $state.commands -isnot [array]) {
        throw 'Lighting command activity could not be verified; no service stop was requested.'
    }
    $terminalStatuses = @('confirmed', 'acknowledged', 'unavailable', 'unsupported', 'superseded', 'failed')
    foreach ($command in $state.commands) {
        if ($command.status -notin ($terminalStatuses + @('partial')) -or
            $command.results -isnot [array] -or $command.results.Count -eq 0 -or
            @($command.results | Where-Object { $_.status -notin $terminalStatuses }).Count -gt 0) {
            throw 'Lighting commands are active or their completion cannot be verified. Wait for them to finish and rerun Reconfigure; no service stop was requested.'
        }
    }
    $hasPeripheralCommands = if ($state -is [System.Collections.IDictionary]) {
        $state.Contains('peripheralCommands')
    }
    else {
        $null -ne $state.PSObject.Properties['peripheralCommands']
    }
    if ($hasPeripheralCommands) {
        if ($state.peripheralCommands -isnot [array]) {
            throw 'Peripheral command activity could not be verified; no service stop was requested.'
        }
        foreach ($operation in $state.peripheralCommands) {
            if ($operation.status -notin ($terminalStatuses + @('partial')) -or
                $operation.members -isnot [array] -or $operation.members.Count -eq 0 -or
                @($operation.members | Where-Object { $_.status -notin $terminalStatuses }).Count -gt 0) {
                throw 'Peripheral commands are active or their completion cannot be verified. Wait for them to finish and rerun Reconfigure; no service stop was requested.'
            }
        }
    }
}

function Stop-LumaByteTask([switch]$ForMigration) {
    $task = Get-LumaByteTask
    if (-not $task) { return }
    if (-not (Test-OwnedTask $task)) { throw 'The scheduled task is not managed by this project; it was left unchanged.' }

    $taskProcessId = Get-LumaByteTaskProcessId
    $listeners = @(Get-LumaByteListenerProcessIds)
    if ($listeners.Count -gt 0 -and (-not $taskProcessId -or @($listeners | Where-Object { $_ -ne $taskProcessId }).Count -gt 0)) {
        throw "Port $port is occupied by a process that is not owned by the LumaByte task; it was left untouched."
    }
    if ($taskProcessId -or [string]$task.State -in @('Running', 'Queued')) {
        if ([string]$task.Principal.LogonType -eq 'Password' -and -not $taskProcessId) {
            throw 'Task Scheduler does not report the running LumaByte process; it was left untouched.'
        }
        if ($ForMigration) { Assert-LumaByteCommandsIdle }
        # A server running from another checkout still owns its original pipe ACL.
        $useSchedulerForMigration = $ForMigration -and -not (Test-CurrentTaskAction $task)
        if ([string]$task.Principal.LogonType -eq 'Password' -and -not $useSchedulerForMigration) {
            Send-LumaByteGracefulStopRequest $taskProcessId
        }
        else {
            Stop-ScheduledTask -TaskName $taskName -TaskPath $taskPath -ErrorAction Stop
        }
        Wait-LumaByteTaskStopped
    }
    elseif ($listeners.Count -gt 0) {
        throw "Port $port is occupied, but Task Scheduler does not report a running LumaByte task; no process was stopped."
    }
}

function Get-LumaByteCredential {
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $securePassword = $null
    try {
        $securePassword = Read-Host -Prompt "Enter the Windows account password for $user. Input is hidden." -AsSecureString -ErrorAction Stop
    }
    catch {
        if ($securePassword) { $securePassword.Dispose() }
        throw 'The local Windows password prompt failed or was canceled; no task changes were made.'
    }
    if (-not $securePassword) { throw 'The local credential prompt was canceled; no task changes were made.' }
    if ($securePassword.Length -eq 0) {
        $securePassword.Dispose()
        throw 'A nonempty Windows account password is required; no task changes were made.'
    }
    return $securePassword
}

function New-LumaByteTask {
    $arguments = '"' + $serverLauncher + '" production'
    $taskAction = New-ScheduledTaskAction -Execute $nodePath -Argument $arguments -WorkingDirectory $projectRoot
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Password -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
    return New-ScheduledTask -Action $taskAction -Trigger $trigger -Principal $principal -Settings $settings -Description $taskDescription
}

function Assert-LumaBytePrerequisites {
    if (-not (Test-Path -LiteralPath $nodePath -PathType Leaf)) { throw 'The portable Node.js 24 installation is unavailable.' }
    if (-not (Test-Path -LiteralPath $entryPoint -PathType Leaf)) { throw 'The compiled backend is missing; run npm run build.' }
    if (-not (Test-Path -LiteralPath $serverLauncher -PathType Leaf)) { throw 'The LumaByte server launcher is missing.' }
}

function Remove-PartialLumaByteTask {
    $task = Get-LumaByteTask
    if (-not $task -or -not (Test-OwnedTask $task)) { return }
    try {
        Stop-LumaByteTask
        Unregister-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Confirm:$false -ErrorAction Stop
    }
    catch {
        try { Disable-ScheduledTask -TaskName $taskName -TaskPath $taskPath -ErrorAction Stop | Out-Null } catch { }
    }
}

function Register-LumaByteBackgroundTask([Security.SecureString]$SecurePassword) {
    $passwordPointer = [IntPtr]::Zero
    $password = $null
    $registrationFailed = $false
    try {
        $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecurePassword)
        $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
        if ([string]::IsNullOrEmpty($password)) { throw 'A nonempty Windows account password is required.' }
        $definition = New-LumaByteTask
        Register-ScheduledTask -TaskName $taskName -TaskPath $taskPath -InputObject $definition -User ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -Password $password -ErrorAction Stop | Out-Null
    }
    catch {
        $registrationFailed = $true
    }
    finally {
        if ($passwordPointer -ne [IntPtr]::Zero) {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
        }
        $password = $null
    }

    if ($registrationFailed) {
        Remove-PartialLumaByteTask
        throw 'Task Scheduler could not register the background task. Confirm the current Windows account password locally and rerun the command; no interactive fallback was created.'
    }

    try {
        $registered = Get-LumaByteTask
        if (-not (Test-BackgroundTask $registered)) { throw 'Task Scheduler did not retain the required AtLogon password configuration.' }
        return 'InstalledBackground'
    }
    catch {
        Remove-PartialLumaByteTask
        throw 'Task Scheduler could not register the background task. Confirm the current Windows account password locally and rerun the command; no interactive fallback was created.'
    }
}

function Restore-LumaByteTaskDefinition([string]$TaskXml, [bool]$WasRunning, [Security.SecureString]$SecurePassword) {
    if ([string]::IsNullOrWhiteSpace($TaskXml)) { throw 'The saved LumaByte task definition is unavailable.' }
    try { [xml]$taskDefinition = $TaskXml }
    catch { throw 'The saved LumaByte task definition could not be read.' }

    $logonType = [string]$taskDefinition.Task.Principals.Principal.LogonType
    if ($logonType -ieq 'Password') {
        if (-not $SecurePassword) { throw 'The saved Password task cannot be restored without the locally supplied account credential.' }
        $passwordPointer = [IntPtr]::Zero
        $password = $null
        try {
            $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecurePassword)
            $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
            Register-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Xml $TaskXml -User ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -Password $password -Force -ErrorAction Stop | Out-Null
        }
        finally {
            if ($passwordPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer) }
            $password = $null
        }
    }
    else {
        Register-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Xml $TaskXml -Force -ErrorAction Stop | Out-Null
    }

    $restored = Get-LumaByteTask
    if (-not (Test-OwnedTask $restored)) { throw 'The original LumaByte task definition could not be verified after recovery.' }
    if (-not $WasRunning) { return }

    $taskProcessId = Get-LumaByteTaskProcessId
    $listeners = @(Get-LumaByteListenerProcessIds)
    if ($listeners.Count -gt 0 -and (-not $taskProcessId -or $listeners.Count -ne 1 -or $listeners[0] -ne $taskProcessId)) {
        throw "Port $port is occupied by a process that is not owned by the restored LumaByte task; it was left untouched."
    }
    if (-not $taskProcessId) {
        Start-ScheduledTask -TaskName $taskName -TaskPath $taskPath -ErrorAction Stop
    }

    $null = Wait-LumaByteHealth -TimeoutSeconds 60
    $null = Wait-LumaByteDeviceReadiness -TimeoutSeconds 60
    $taskProcessId = Get-LumaByteTaskProcessId
    $listeners = @(Get-LumaByteListenerProcessIds)
    if (-not $taskProcessId -or $listeners.Count -ne 1 -or $listeners[0] -ne $taskProcessId) {
        throw 'The restored LumaByte task does not own the only listener on port 4780.'
    }
}

function Register-LumaByteTask {
    Assert-LumaBytePrerequisites
    $existing = Get-LumaByteTask
    if ($existing) {
        if (-not (Test-OwnedTask $existing)) { throw 'A task named LumaByte exists but is not managed by this project; it was left unchanged.' }
        if (Test-BackgroundTask $existing) { return 'AlreadyInstalled' }
        throw 'The existing LumaByte task uses a legacy logon mode. Run -Action Reconfigure to migrate it safely.'
    }

    $securePassword = Get-LumaByteCredential
    try { return Register-LumaByteBackgroundTask $securePassword }
    finally { if ($securePassword) { $securePassword.Dispose() } }
}

function Assert-ExistingServiceReady($Task) {
    if ([string]$Task.State -eq 'Running') {
        $null = Wait-LumaByteHealth -TimeoutSeconds 10
        $null = Wait-LumaByteDeviceReadiness -TimeoutSeconds 10
        Assert-LumaByteCommandsIdle
        return
    }
    if (Test-PortListening) { throw "Port $port is already in use while the LumaByte task is not running; no process was stopped." }
}

function Invoke-LumaByteReconfigure {
    Assert-LumaBytePrerequisites
    $existing = Get-LumaByteTask
    if ($existing -and -not (Test-OwnedTask $existing)) {
        throw 'A task named LumaByte exists but is not managed by this project; it was left unchanged.'
    }
    if ($existing -and (Test-BackgroundTask $existing)) {
        $startedAfter = [datetime]::MinValue
        if ([string]$existing.State -ne 'Running') {
            if (Test-PortListening) { throw "Port $port is already in use by another local service." }
            $startedAfter = Get-Date
            Start-ScheduledTask -TaskName $taskName -TaskPath $taskPath -ErrorAction Stop
        }
        $null = Wait-LumaByteHealth -TimeoutSeconds 60 -StartedAfter $startedAfter
        $deviceCount = Wait-LumaByteDeviceReadiness -TimeoutSeconds 60
        $taskProcessId = Get-LumaByteTaskProcessId
        $listeners = @(Get-LumaByteListenerProcessIds)
        if (-not $taskProcessId -or $listeners.Count -ne 1 -or $listeners[0] -ne $taskProcessId) {
            throw 'The Task Scheduler instance does not own the only listener on port 4780.'
        }
        return "AlreadyConfigured; devicesAccessible=$deviceCount"
    }
    $legacyTaskXml = $null
    $legacyWasRunning = $false
    if ($existing) {
        Assert-ExistingServiceReady $existing
        try {
            $legacyTaskXml = Export-ScheduledTask -TaskName $taskName -TaskPath $taskPath -ErrorAction Stop
        }
        catch {
            throw 'The existing LumaByte task definition could not be preserved in memory; no task changes were made.'
        }
        if ([string]::IsNullOrWhiteSpace([string]$legacyTaskXml)) {
            throw 'The existing LumaByte task definition could not be preserved in memory; no task changes were made.'
        }
        $legacyWasRunning = [string]$existing.State -in @('Running', 'Queued')
    }

    $securePassword = Get-LumaByteCredential
    $legacyDisabled = $false
    $legacyRemoved = $false
    $newTaskRegistered = $false
    $migrationStage = 'prepare the existing task'
    try {
        if ($existing) {
            $migrationStage = 'disable the existing task'
            Disable-ScheduledTask -TaskName $taskName -TaskPath $taskPath -ErrorAction Stop | Out-Null
            $legacyDisabled = $true
            $migrationStage = 'stop the existing task'
            Stop-LumaByteTask -ForMigration
            $migrationStage = 'remove the existing task definition'
            Unregister-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Confirm:$false -ErrorAction Stop
            $legacyRemoved = $true
        }

        $migrationStage = 'register the main checkout task'
        $null = Register-LumaByteBackgroundTask $securePassword
        $newTaskRegistered = $true
        $startedAfter = (Get-Date).AddSeconds(-1)
        $migrationStage = 'start the main checkout task'
        Start-ScheduledTask -TaskName $taskName -TaskPath $taskPath -ErrorAction Stop
        $migrationStage = 'verify main checkout health and devices'
        $null = Wait-LumaByteHealth -TimeoutSeconds 60 -StartedAfter $startedAfter
        $deviceCount = Wait-LumaByteDeviceReadiness -TimeoutSeconds 60
        $migrationStage = 'verify main checkout process ownership'
        $task = Get-LumaByteTask
        if (-not (Test-BackgroundTask $task)) { throw 'The running task no longer matches the required background configuration.' }
        $taskProcessId = Get-LumaByteTaskProcessId
        $listeners = @(Get-LumaByteListenerProcessIds)
        if (-not $taskProcessId -or $listeners.Count -ne 1 -or $listeners[0] -ne $taskProcessId) {
            throw 'The Task Scheduler instance does not own the only listener on port 4780.'
        }
        if ((Get-Process -Id $taskProcessId -ErrorAction Stop).SessionId -ne 0) {
            throw 'The replacement LumaByte process is not running in background Session 0.'
        }
        return "ReconfiguredBackground; devicesAccessible=$deviceCount"
    }
    catch {
        $originalFailure = $_.Exception
        $originalDiagnostic = Get-LumaByteExceptionDiagnostic $originalFailure
        $cleanupFailed = $false
        $previousTaskRestored = $false
        $task = Get-LumaByteTask
        if ($task -and (Test-OwnedTask $task) -and ($newTaskRegistered -or $legacyRemoved)) {
            try {
                if ([string]$task.State -eq 'Running' -or (Get-LumaByteTaskProcessId)) { Stop-LumaByteTask }
                Unregister-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Confirm:$false -ErrorAction Stop
            }
            catch {
                $cleanupFailed = $true
                try { Disable-ScheduledTask -TaskName $taskName -TaskPath $taskPath -ErrorAction Stop | Out-Null } catch { }
            }
        }

        if ($existing -and ($legacyDisabled -or $legacyRemoved -or $newTaskRegistered)) {
            try {
                Restore-LumaByteTaskDefinition $legacyTaskXml $legacyWasRunning $securePassword
                $previousTaskRestored = $true
            }
            catch {
                $cleanupFailed = $true
            }
        }
        if ($cleanupFailed) {
            $state = 'Automatic recovery could not fully restore the previous task. Inspect Status before recovery; no unrelated process was terminated.'
        }
        elseif ($previousTaskRestored) {
            $state = 'The original LumaByte task definition was restored.'
        }
        elseif ($newTaskRegistered) {
            $state = 'The failed new task was removed.'
        }
        elseif ($existing) {
            $state = 'The existing task was left unchanged.'
        }
        else {
            $state = 'No LumaByte task was registered.'
        }
        throw [InvalidOperationException]::new("Background reconfiguration failed during '$migrationStage'. Original failure: $originalDiagnostic. $state Application data and DPAPI credentials were not modified. Recovery: rerun scripts/lumabyte.ps1 -Action Reconfigure from this checkout and enter the same Windows account password at the PowerShell console prompt.", $originalFailure)
    }
    finally {
        if ($securePassword) { $securePassword.Dispose() }
    }
}

function Get-StatusJson {
    $task = Get-LumaByteTask
    $taskInfo = $null
    if ($task) {
        try { $taskInfo = Get-ScheduledTaskInfo -TaskName $taskName -TaskPath $taskPath -ErrorAction Stop }
        catch { $taskInfo = $null }
    }
    $health = Get-LumaByteHealth
    $state = Get-LumaByteState
    $taskProcessId = $null
    try { $taskProcessId = Get-LumaByteTaskProcessId } catch { }
    $listeners = @(Get-LumaByteListenerProcessIds)
    $listenerProcessId = if ($listeners.Count -eq 1) { [int]$listeners[0] } else { $null }
    $sessionId = $null
    if ($taskProcessId) {
        try { $sessionId = (Get-CimInstance Win32_Process -Filter "ProcessId=$taskProcessId" -ErrorAction Stop).SessionId }
        catch { $sessionId = $null }
    }
    $healthStatus = if ($health) { [string]$health.status } else { 'unavailable' }
    $stateName = if ($task) { [string]$task.State } else { 'NotInstalled' }
    $lastRunTime = if ($taskInfo) { $taskInfo.LastRunTime } else { $null }
    $lastTaskResult = if ($taskInfo) { $taskInfo.LastTaskResult } else { $null }
    $deviceCount = if ($state) { $state.devices.Count } else { 0 }
    $onlineDeviceCount = if ($state) { @($state.devices | Where-Object { $_.availability -eq 'online' -and $null -ne $_.state }).Count } else { 0 }
    $trigger = Get-TaskTriggerName $task
    return [ordered]@{
        taskInstalled = [bool]$task
        taskOwned = [bool](Test-OwnedTask $task)
        backgroundConfigured = [bool](Test-BackgroundTask $task)
        taskState = $stateName
        trigger = $trigger
        logonType = if ($task) { [string]$task.Principal.LogonType } else { 'None' }
        runWhetherUserIsLoggedOn = [bool](Test-BackgroundTask $task)
        lastRunTime = $lastRunTime
        lastTaskResult = $lastTaskResult
        taskProcessRunning = [bool]$taskProcessId
        taskOwnsListener = [bool]($taskProcessId -and $listeners.Count -eq 1 -and $listenerProcessId -eq $taskProcessId)
        taskProcessSessionId = $sessionId
        port = $port
        portListening = ($listeners.Count -gt 0)
        health = $healthStatus
        registeredDeviceCount = $deviceCount
        onlineDevicesWithKnownState = $onlineDeviceCount
        logDirectory = $logDirectory
    } | ConvertTo-Json -Compress
}

switch ($Action) {
    'Install' {
        $result = Register-LumaByteTask
        Write-Output $result
    }
    'Reconfigure' {
        $result = Invoke-LumaByteReconfigure
        Write-Output $result
    }
    'Remove' {
        $task = Get-LumaByteTask
        if ($task) {
            if (-not (Test-OwnedTask $task)) { throw 'The LumaByte scheduled task is not managed by this project; it was left unchanged.' }
            Stop-LumaByteTask
            Unregister-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Confirm:$false
        }
        Write-Output 'Removed'
    }
    'Start' {
        $task = Get-LumaByteTask
        if (-not $task -or -not (Test-OwnedTask $task)) { throw 'The LumaByte scheduled task is not installed for this Windows account.' }
        if (-not (Test-BackgroundTask $task)) { throw 'The task is not configured for background AtLogon password execution; run -Action Reconfigure first.' }
        $startedAfter = [datetime]::MinValue
        if ($task.State -ne 'Running') {
            if (Test-PortListening) { throw "Port $port is already in use by another local service." }
            $startedAfter = Get-Date
            Start-ScheduledTask -TaskName $taskName -TaskPath $taskPath
        }
        $null = Wait-LumaByteHealth -StartedAfter $startedAfter
        Write-Output 'Started'
    }
    'Stop' {
        Stop-LumaByteTask
        Write-Output 'Stopped'
    }
    'Restart' {
        Stop-LumaByteTask
        $task = Get-LumaByteTask
        if (-not $task -or -not (Test-OwnedTask $task)) { throw 'The LumaByte scheduled task is not installed for this Windows account.' }
        if (-not (Test-BackgroundTask $task)) { throw 'The task is not configured for background AtLogon password execution; run -Action Reconfigure first.' }
        if (Test-PortListening) { throw "Port $port is already in use by another local service." }
        $startedAfter = Get-Date
        Start-ScheduledTask -TaskName $taskName -TaskPath $taskPath
        $null = Wait-LumaByteHealth -StartedAfter $startedAfter
        Write-Output 'Restarted'
    }
    'Status' { Get-StatusJson }
}
