[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$repositoryRoot = Split-Path -Parent $PSScriptRoot
$sourcePath = Join-Path $repositoryRoot 'native\ghoul-hid\main.cpp'
$lifecyclePath = Join-Path $repositoryRoot 'native\ghoul-hid\removal_lifecycle.h'
$outputDirectory = Join-Path $repositoryRoot 'dist\native\ghoul-hid'
$binaryPath = Join-Path $outputDirectory 'ghoul-hid.exe'
$objectPath = Join-Path $outputDirectory 'ghoul-hid.obj'
$staticWebRoot = [System.IO.Path]::GetFullPath((Join-Path $repositoryRoot 'dist\web'))
$helperOutputRoot = [System.IO.Path]::GetFullPath($outputDirectory)
if ($helperOutputRoot.StartsWith("$staticWebRoot$([System.IO.Path]::DirectorySeparatorChar)", [StringComparison]::OrdinalIgnoreCase) -or $helperOutputRoot -eq $staticWebRoot) {
    throw 'The native helper must remain outside the static web root.'
}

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
if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf) -or
    -not (Test-Path -LiteralPath $lifecyclePath -PathType Leaf)) {
    throw 'The Ghoul HID helper source or removal lifecycle gate is missing.'
}

$source = Get-Content -Raw -Encoding utf8 $sourcePath
if ($source -notmatch '\bHidD_SetOutputReport\s*\(' -or
    $source -notmatch '\bReadFile\s*\(' -or
    $source -notmatch '\bCancelIoEx\s*\(' -or
    $source -notmatch 'FILE_FLAG_OVERLAPPED') {
    throw 'The Stage 2 helper must use the reviewed Output call and bounded overlapped Input operations.'
}
if ($source -notmatch 'lifecycle\.tryBeginReportSubmission\s*\(' -or
    $source -match 'removalObserved_\.exchange\s*\(\s*false\s*\)') {
    throw 'The native helper must gate each report on sticky removal state.'
}
if ($source -match '\b(?:HidD_GetOutputReport|HidD_GetInputReport|HidD_GetFeature|WriteFile|DeviceIoControl)\s*\(') {
    throw 'The helper contains an unapproved HID operation.'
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
