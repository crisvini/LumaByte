param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('Install', 'Remove', 'Start', 'Stop', 'Restart', 'Status')]
    [string]$Action,
    [switch]$InteractiveLogon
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
        return $null
    }
}

function Get-CurrentUserSid {
    return [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
}

function ConvertTo-AccountSid([string]$Account) {
    if ($Account -match '^S-1-\d+-') { return $Account }
    try {
        return (New-Object Security.Principal.NTAccount($Account)).Translate([Security.Principal.SecurityIdentifier]).Value
    }
    catch {
        return ''
    }
}

function Test-OwnedTask($Task) {
    if (-not $Task -or $Task.Description -ne $taskDescription -or $Task.Actions.Count -ne 1) { return $false }
    $arguments = [string]$Task.Actions[0].Arguments
    if ($arguments.IndexOf($serverLauncher, [StringComparison]::OrdinalIgnoreCase) -lt 0) { return $false }
    $taskSid = ConvertTo-AccountSid ([string]$Task.Principal.UserId)
    return $taskSid -and $taskSid -eq (Get-CurrentUserSid)
}

function Test-PortListening {
    try {
        return [bool](Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction Stop | Select-Object -First 1)
    }
    catch {
        return $false
    }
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
        if ($taskProcessId -and @($listeners | Where-Object { $_ -ne $taskProcessId }).Count -gt 0) {
            throw "Port $port is already in use by another local service."
        }
        if ($taskProcessId -and $listeners.Count -gt 0) {
            $health = Get-LumaByteHealth
            if ($health -and $health.status -eq 'ok') { return $health }
            if ($health -and $health.status -eq 'degraded') {
                throw 'LumaByte started, but local storage is degraded.'
            }
        }
        Start-Sleep -Seconds 1
    }
    throw 'LumaByte health did not become available before the timeout.'
}

function Wait-LumaBytePortRelease([int]$TimeoutSeconds = 30) {
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if (-not (Test-PortListening)) { return }
        Start-Sleep -Milliseconds 500
    }
    throw "Port $port remains occupied after the scheduled task stopped."
}

function Get-TaskTriggerName($Task) {
    if (-not $Task -or $Task.Triggers.Count -eq 0) { return 'None' }
    $className = [string]$Task.Triggers[0].CimClass.CimClassName
    if ($className -match 'Boot') { return 'AtStartup' }
    if ($className -match 'Logon') { return 'AtLogon' }
    return 'Other'
}

function Get-StatusJson {
    $task = Get-LumaByteTask
    $taskInfo = $null
    if ($task) {
        try { $taskInfo = Get-ScheduledTaskInfo -TaskName $taskName -TaskPath $taskPath -ErrorAction Stop }
        catch { $taskInfo = $null }
    }
    $health = Get-LumaByteHealth
    $healthStatus = if ($health) { [string]$health.status } else { 'unavailable' }
    $state = if ($task) { [string]$task.State } else { 'NotInstalled' }
    $lastRunTime = if ($taskInfo) { $taskInfo.LastRunTime } else { $null }
    $lastTaskResult = if ($taskInfo) { $taskInfo.LastTaskResult } else { $null }
    $trigger = Get-TaskTriggerName $task
    return [ordered]@{
        taskInstalled = [bool]$task
        taskOwned = [bool](Test-OwnedTask $task)
        taskState = $state
        trigger = $trigger
        lastRunTime = $lastRunTime
        lastTaskResult = $lastTaskResult
        port = $port
        portListening = (Test-PortListening)
        health = $healthStatus
        logDirectory = $logDirectory
    } | ConvertTo-Json -Compress
}

function New-LumaByteTask($Trigger, [string]$LogonType) {
    $arguments = '"' + $serverLauncher + '" production'
    $taskAction = New-ScheduledTaskAction -Execute $nodePath -Argument $arguments -WorkingDirectory $projectRoot
    $principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType $LogonType -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
    return New-ScheduledTask -Action $taskAction -Trigger $Trigger -Principal $principal -Settings $settings -Description $taskDescription
}

function Register-LumaByteTask {
    if (-not (Test-Path -LiteralPath $nodePath -PathType Leaf)) { throw 'The portable Node.js 24 installation is unavailable.' }
    if (-not (Test-Path -LiteralPath $entryPoint -PathType Leaf)) { throw 'The compiled backend is missing; run npm run build.' }
    if (-not (Test-Path -LiteralPath $serverLauncher -PathType Leaf)) { throw 'The LumaByte server launcher is missing.' }

    $existing = Get-LumaByteTask
    if ($existing -and -not (Test-OwnedTask $existing)) {
        throw 'A task named LumaByte already exists and is not managed by this project.'
    }
    if ($existing) { return 'AlreadyInstalled' }

    $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $credential = $null
    $plainPassword = $null
    $startupRegistered = $false
    try {
        if (-not $InteractiveLogon) {
            $credential = Get-Credential -UserName $user -Message 'Enter the Windows account password locally for LumaByte startup before sign-in.' -ErrorAction Stop
        }
        if ($credential) {
            $plainPassword = $credential.GetNetworkCredential().Password
            $task = New-LumaByteTask (New-ScheduledTaskTrigger -AtStartup) 'Password'
            Register-ScheduledTask -TaskName $taskName -TaskPath $taskPath -InputObject $task -User $user -Password $plainPassword -Force | Out-Null
            $startupRegistered = $true
        }
    }
    catch {
        $startupRegistered = $false
    }
    finally {
        $plainPassword = $null
        if ($credential -and $credential.Password) { $credential.Password.Dispose() }
    }

    if (-not $startupRegistered) {
        $task = New-LumaByteTask (New-ScheduledTaskTrigger -AtLogOn -User $user) 'Interactive'
        Register-ScheduledTask -TaskName $taskName -TaskPath $taskPath -InputObject $task -Force | Out-Null
        return 'InstalledAtLogon'
    }
    return 'InstalledAtStartup'
}

function Stop-LumaByteTask {
    $task = Get-LumaByteTask
    if (-not $task) { return }
    if (-not (Test-OwnedTask $task)) { throw 'The scheduled task is not managed by this project.' }
    if ($task.State -eq 'Running') {
        Stop-ScheduledTask -TaskName $taskName -TaskPath $taskPath
        Wait-LumaBytePortRelease
    }
}

switch ($Action) {
    'Install' {
        $result = Register-LumaByteTask
        Write-Output $result
    }
    'Remove' {
        $task = Get-LumaByteTask
        if ($task) {
            if (-not (Test-OwnedTask $task)) { throw 'The scheduled task is not managed by this project; it was left unchanged.' }
            Stop-LumaByteTask
            Unregister-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Confirm:$false
        }
        Write-Output 'Removed'
    }
    'Start' {
        $task = Get-LumaByteTask
        if (-not $task -or -not (Test-OwnedTask $task)) { throw 'The LumaByte scheduled task is not installed for this Windows account.' }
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
        if (Test-PortListening) { throw "Port $port is already in use by another local service." }
        $startedAfter = Get-Date
        Start-ScheduledTask -TaskName $taskName -TaskPath $taskPath
        $null = Wait-LumaByteHealth -StartedAfter $startedAfter
        Write-Output 'Restarted'
    }
    'Status' { Get-StatusJson }
}
