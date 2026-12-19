[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateRange(1, 65535)]
    [int]$Port
)

$ErrorActionPreference = 'Stop'
$listeners = @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique)
if ($listeners.Count -ne 1) { throw 'The expected LumaByte listener is unavailable.' }

$processes = @(Get-CimInstance -ClassName Win32_Process -Property ProcessId, ParentProcessId, KernelModeTime, UserModeTime)
$owned = New-Object 'System.Collections.Generic.HashSet[int]'
$null = $owned.Add([int]$listeners[0])
do {
    $changed = $false
    foreach ($process in $processes) {
        if ($owned.Contains([int]$process.ParentProcessId) -and $owned.Add([int]$process.ProcessId)) {
            $changed = $true
        }
    }
} while ($changed)

$ownedIds = [int[]]@($owned | ForEach-Object { $_ })
$processMetrics = @(Get-Process -Id $ownedIds -ErrorAction SilentlyContinue)
if ($processMetrics.Count -eq 0) { throw 'The LumaByte process metrics are unavailable.' }
$ownedProcesses = @($processes | Where-Object { $owned.Contains([int]$_.ProcessId) })
$cpuTicks = 0.0
foreach ($process in $ownedProcesses) {
    $cpuTicks += [double]$process.KernelModeTime + [double]$process.UserModeTime
}
$cpuSeconds = $cpuTicks / 10000000
$privateBytes = [long](($processMetrics | Measure-Object -Property PrivateMemorySize64 -Sum).Sum)
$handleCount = [long](($processMetrics | Measure-Object -Property HandleCount -Sum).Sum)
$otherPort = if ($Port -eq 4780) { 4781 } else { 4780 }
$otherLumaByteListener = @(Get-NetTCPConnection -State Listen -LocalPort $otherPort -ErrorAction SilentlyContinue).Count -gt 0
$competingRgbSoftware = $false
foreach ($processName in @('GHOUL', 'OpenRGB', 'SignalRGB')) {
    if (@(Get-Process -Name $processName -ErrorAction SilentlyContinue).Count -gt 0) {
        $competingRgbSoftware = $true
        break
    }
}

[ordered]@{
    sampledAtUtc = [DateTime]::UtcNow.ToString('o')
    cpuSeconds = [Math]::Round($cpuSeconds, 3)
    privateBytes = $privateBytes
    handleCount = $handleCount
    processCount = $processMetrics.Count
    otherLumaByteListener = $otherLumaByteListener
    competingRgbSoftware = $competingRgbSoftware
} | ConvertTo-Json -Compress
