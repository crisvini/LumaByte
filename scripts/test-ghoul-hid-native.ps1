[CmdletBinding()]
param(
    [switch]$CompilerReady,
    [switch]$BuildHelper
)

$ErrorActionPreference = 'Stop'
$repositoryRoot = Split-Path -Parent $PSScriptRoot

if (-not $CompilerReady -and ((-not (Get-Command 'cl.exe' -ErrorAction SilentlyContinue)) -or $env:VSCMD_ARG_TGT_ARCH -ne 'x64')) {
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (-not (Test-Path -LiteralPath $vswhere -PathType Leaf)) {
        throw 'MSVC cl.exe is unavailable and vswhere.exe was not found.'
    }
    $installationPath = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if ($LASTEXITCODE -ne 0 -or -not $installationPath) {
        throw 'The Visual Studio x64 C++ tools are unavailable.'
    }
    $developerCommand = Join-Path $installationPath 'Common7\Tools\VsDevCmd.bat'
    if (-not (Test-Path -LiteralPath $developerCommand -PathType Leaf)) {
        throw 'VsDevCmd.bat is unavailable for the selected Visual Studio installation.'
    }

    $batchPath = Join-Path ([IO.Path]::GetTempPath()) "lumabyte-ghoul-native-$([Guid]::NewGuid().ToString('N')).cmd"
    $buildHelperArgument = if ($BuildHelper) { ' -BuildHelper' } else { '' }
    $batch = @"
@echo off
call "$developerCommand" -arch=x64 -host_arch=x64 -no_logo
if errorlevel 1 exit /b %errorlevel%
powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PSCommandPath" -CompilerReady$buildHelperArgument
exit /b %errorlevel%
"@
    [IO.File]::WriteAllText($batchPath, $batch, [Text.Encoding]::ASCII)
    try {
        & $env:ComSpec /d /c $batchPath
        if ($LASTEXITCODE -ne 0) { throw "Native lifecycle tests failed with exit code $LASTEXITCODE." }
    } finally {
        Remove-Item -LiteralPath $batchPath -Force -ErrorAction SilentlyContinue
    }
    return
}

if ($env:VSCMD_ARG_TGT_ARCH -ne 'x64') {
    throw 'Native lifecycle tests require the x64 MSVC environment.'
}
$compiler = Get-Command 'cl.exe' -ErrorAction SilentlyContinue
if (-not $compiler) { throw 'MSVC cl.exe is unavailable.' }

if ($BuildHelper) {
    & (Join-Path $PSScriptRoot 'build-ghoul-hid.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'The Ghoul HID x64 helper build failed.' }
    return
}

$sourcePath = Join-Path $repositoryRoot 'native\ghoul-hid\removal_lifecycle_tests.cpp'
$outputDirectory = Join-Path $repositoryRoot 'dist\native\ghoul-hid\tests'
$binaryPath = Join-Path $outputDirectory 'removal_lifecycle_tests.exe'
$objectPath = Join-Path $outputDirectory 'removal_lifecycle_tests.obj'
New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null

& $compiler.Source /nologo /std:c++20 /EHsc /W4 /WX /MT /DUNICODE /D_UNICODE "/Fo$objectPath" "/Fe$binaryPath" $sourcePath /link /SUBSYSTEM:CONSOLE /MACHINE:X64 /INCREMENTAL:NO /DYNAMICBASE /NXCOMPAT
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $binaryPath -PathType Leaf)) {
    throw 'The Ghoul HID native lifecycle test build failed.'
}
& $binaryPath
if ($LASTEXITCODE -ne 0) { throw 'The Ghoul HID native lifecycle tests failed.' }

$repositoryRoot = Split-Path -Parent $PSScriptRoot
$helperPath = Join-Path $repositoryRoot 'dist\native\ghoul-hid\ghoul-hid.exe'
$staticWebRoot = [System.IO.Path]::GetFullPath((Join-Path $repositoryRoot 'dist\web'))
& (Join-Path $PSScriptRoot 'build-ghoul-hid.ps1')
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $helperPath -PathType Leaf)) {
    throw 'The packaged Ghoul HID helper was not built.'
}
if ([System.IO.Path]::GetFullPath($helperPath).StartsWith("$staticWebRoot$([System.IO.Path]::DirectorySeparatorChar)", [StringComparison]::OrdinalIgnoreCase)) {
    throw 'The native helper was packaged inside the static web root.'
}
$helperStream = [IO.File]::OpenRead($helperPath)
try {
    $reader = [IO.BinaryReader]::new($helperStream)
    $helperStream.Position = 0x3c
    $peOffset = $reader.ReadInt32()
    if ($peOffset -lt 0 -or $peOffset -gt ($helperStream.Length - 6)) { throw 'The packaged helper is not a valid PE image.' }
    $helperStream.Position = $peOffset
    if ($reader.ReadUInt32() -ne 0x00004550 -or $reader.ReadUInt16() -ne 0x8664) { throw 'The packaged helper is not x64.' }
} finally {
    $helperStream.Dispose()
}
'Ghoul HID lifecycle and x64 package checks passed.'
