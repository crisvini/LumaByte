[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$repositoryRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$localAppData = [Environment]::GetFolderPath('LocalApplicationData')
$productionData = Join-Path $localAppData 'LumaByte\production'
$backupRoot = Join-Path $localAppData 'LumaByte\release-backups'
$backupId = 'stage8-' + [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$backupDirectory = Join-Path $backupRoot $backupId
$systemSid = New-Object Security.Principal.SecurityIdentifier('S-1-5-18')
$userSid = [Security.Principal.WindowsIdentity]::GetCurrent().User

function Set-RestrictedDirectoryAcl([string]$Path) {
    [System.IO.Directory]::CreateDirectory($Path) | Out-Null
    $acl = New-Object Security.AccessControl.DirectorySecurity
    $acl.SetAccessRuleProtection($true, $false)
    $acl.SetOwner($userSid)
    foreach ($sid in @($userSid, $systemSid)) {
        $rule = New-Object Security.AccessControl.FileSystemAccessRule(
            $sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
        $null = $acl.AddAccessRule($rule)
    }
    (Get-Item -LiteralPath $Path).SetAccessControl($acl)
}

function Assert-CopyHash([string]$Source, [string]$Destination) {
    $sourceHash = (Get-FileHash -LiteralPath $Source -Algorithm SHA256).Hash
    $destinationHash = (Get-FileHash -LiteralPath $Destination -Algorithm SHA256).Hash
    if ($sourceHash -cne $destinationHash) { throw 'The protected release backup failed hash verification.' }
}

if (-not $localAppData -or -not (Test-Path -LiteralPath (Join-Path $repositoryRoot 'dist') -PathType Container) -or
    -not (Test-Path -LiteralPath (Join-Path $repositoryRoot '.env.production') -PathType Leaf)) {
    throw 'The production backup source is incomplete.'
}
$task = Get-ScheduledTask -TaskName 'LumaByte' -TaskPath '\' -ErrorAction SilentlyContinue
if ($task -and [string]$task.State -eq 'Running') {
    throw 'Stop LumaByte through scripts/lumabyte.ps1 before creating a consistent release backup.'
}
if (Get-NetTCPConnection -State Listen -LocalPort 4780 -ErrorAction SilentlyContinue) {
    throw 'Port 4780 is active; no release backup was created.'
}
Set-RestrictedDirectoryAcl $backupRoot
Set-RestrictedDirectoryAcl $backupDirectory

$distSource = Join-Path $repositoryRoot 'dist'
$distDestination = Join-Path $backupDirectory 'dist'
Copy-Item -LiteralPath $distSource -Destination $distDestination -Recurse
$sourceDistFiles = @(Get-ChildItem -LiteralPath $distSource -File -Recurse)
foreach ($file in $sourceDistFiles) {
    $relative = $file.FullName.Substring($distSource.Length).TrimStart([char[]]@('\', '/'))
    Assert-CopyHash $file.FullName (Join-Path $distDestination $relative)
}

$envSource = Join-Path $repositoryRoot '.env.production'
$envDestination = Join-Path $backupDirectory '.env.production'
Copy-Item -LiteralPath $envSource -Destination $envDestination
Assert-CopyHash $envSource $envDestination

$stateFiles = @(Get-ChildItem -LiteralPath $productionData -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like 'state*' })
if ($stateFiles.Count -eq 0) { throw 'The production state snapshot is unavailable.' }
$stateBackupDirectory = Join-Path $backupDirectory 'production-state'
[System.IO.Directory]::CreateDirectory($stateBackupDirectory) | Out-Null
foreach ($file in $stateFiles) {
    $destination = Join-Path $stateBackupDirectory $file.Name
    Copy-Item -LiteralPath $file.FullName -Destination $destination
    Assert-CopyHash $file.FullName $destination
}

$schemaVersion = $null
try {
    $snapshot = Get-Content -Raw -Encoding utf8 (Join-Path $productionData 'state.json') | ConvertFrom-Json
    $schemaVersion = [int]$snapshot.schemaVersion
} catch { }

[ordered]@{
    backupId = $backupId
    validated = $true
    schemaVersion = $schemaVersion
    stateFiles = $stateFiles.Count
    distributionFiles = $sourceDistFiles.Count
    protectedForCurrentUserAndSystem = $true
} | ConvertTo-Json -Compress
