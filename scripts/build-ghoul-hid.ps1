[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$repositoryRoot = Split-Path -Parent $PSScriptRoot
$sourcePath = Join-Path $repositoryRoot 'native\ghoul-hid\main.cpp'
$outputDirectory = Join-Path $repositoryRoot 'dist\native\ghoul-hid'
$binaryPath = Join-Path $outputDirectory 'ghoul-hid.exe'
$objectPath = Join-Path $outputDirectory 'ghoul-hid.obj'

if (-not [Environment]::Is64BitOperatingSystem) {
    throw 'The Ghoul HID helper requires 64-bit Windows.'
}
$compiler = Get-Command 'cl.exe' -ErrorAction SilentlyContinue
if (-not $compiler) {
    throw 'MSVC cl.exe is unavailable. Install or select the Visual Studio C++ workload and Windows SDK.'
}
if ($env:VSCMD_ARG_TGT_ARCH -ne 'x64') {
    throw 'Open an x64 Native Tools for Visual Studio PowerShell before building the helper.'
}
if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
    throw 'The Ghoul HID helper source is missing.'
}

$source = Get-Content -Raw -Encoding utf8 $sourcePath
if ($source -match '\b(?:HidD_SetOutputReport|HidD_GetOutputReport|HidD_GetInputReport|HidD_GetFeature|ReadFile|WriteFile|DeviceIoControl)\s*\(') {
    throw 'The Stage 1 helper must not read or transmit HID reports.'
}

New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null
$compilerArguments = @(
    '/nologo', '/std:c++20', '/EHsc', '/W4', '/WX', '/MT', '/O2',
    '/DUNICODE', '/D_UNICODE', "/Fo$objectPath", "/Fe$binaryPath", $sourcePath,
    '/link', '/SUBSYSTEM:CONSOLE', '/MACHINE:X64', '/INCREMENTAL:NO', '/Brepro',
    '/OPT:REF', '/OPT:ICF', '/DYNAMICBASE', '/NXCOMPAT',
    'setupapi.lib', 'hid.lib', 'cfgmgr32.lib', 'advapi32.lib'
)
& $compiler.Source @compilerArguments
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $binaryPath -PathType Leaf)) {
    throw 'The Ghoul HID helper build failed.'
}

$stream = [System.IO.File]::OpenRead($binaryPath)
try {
    $reader = [System.IO.BinaryReader]::new($stream)
    $stream.Position = 0x3c
    $peOffset = $reader.ReadInt32()
    if ($peOffset -lt 0 -or $peOffset -gt ($stream.Length - 6)) {
        throw 'The helper output is not a valid PE image.'
    }
    $stream.Position = $peOffset
    if ($reader.ReadUInt32() -ne 0x00004550 -or $reader.ReadUInt16() -ne 0x8664) {
        throw 'The helper output is not an x64 Windows executable.'
    }
} finally {
    $stream.Dispose()
}

Write-Output 'Ghoul HID helper built and packaged under dist/native/ghoul-hid as x64.'
