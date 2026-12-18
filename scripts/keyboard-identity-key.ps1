param(
    [ValidateSet('development', 'production')]
    [string]$Mode = 'development',
    [switch]$Create
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$directory = Join-Path $env:LOCALAPPDATA "LumaByte\$Mode"
$path = Join-Path $directory 'keyboard-identity.key.dpapi'
[IO.Directory]::CreateDirectory($directory) | Out-Null
if (-not [IO.File]::Exists($path)) {
    if (-not $Create) { exit 1 }
    $key = New-Object byte[] 32
    $random = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $random.GetBytes($key) } finally { $random.Dispose() }
    try {
        $protected = [Security.Cryptography.ProtectedData]::Protect($key, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
        $stream = [IO.File]::Open($path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
        try { $stream.Write($protected, 0, $protected.Length); $stream.Flush($true) } finally { $stream.Dispose() }
    } finally { [Array]::Clear($key, 0, $key.Length) }
}
$blob = [IO.File]::ReadAllBytes($path)
$key = [Security.Cryptography.ProtectedData]::Unprotect($blob, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
try {
    if ($key.Length -ne 32) { exit 1 }
    $output = [Console]::OpenStandardOutput()
    $output.Write($key, 0, $key.Length)
    $output.Flush()
} finally { [Array]::Clear($key, 0, $key.Length) }
