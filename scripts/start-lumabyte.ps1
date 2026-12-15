$ErrorActionPreference = 'Stop'

$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$localAppData = [Environment]::GetFolderPath('LocalApplicationData')
$nodePath = Join-Path $localAppData 'LumaByte\tools\node-v24.24.0-win-x64\node.exe'
$entryPoint = Join-Path $projectRoot 'dist\src\server\index.js'

if (-not (Test-Path -LiteralPath $nodePath -PathType Leaf)) {
    [Console]::Error.WriteLine('The portable Node.js 24 installation is unavailable.')
    exit 1
}
if (-not (Test-Path -LiteralPath $entryPoint -PathType Leaf)) {
    [Console]::Error.WriteLine('The compiled LumaByte backend is missing; run npm run build.')
    exit 1
}

$previousMode = $env:LUMABYTE_MODE
$previousHost = $env:LUMABYTE_HOST
$previousPort = $env:LUMABYTE_PORT
try {
    $env:LUMABYTE_MODE = 'production'
    $env:LUMABYTE_HOST = '127.0.0.1'
    $env:LUMABYTE_PORT = '4780'
    $quotedEntryPoint = '"' + $entryPoint.Replace('"', '\"') + '"'
    $process = Start-Process -FilePath $nodePath -ArgumentList $quotedEntryPoint -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -Wait
    exit $process.ExitCode
}
finally {
    $env:LUMABYTE_MODE = $previousMode
    $env:LUMABYTE_HOST = $previousHost
    $env:LUMABYTE_PORT = $previousPort
}
