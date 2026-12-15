param([Parameter(Mandatory=$true)][ValidateSet('bulb-1','bulb-2')][string]$Alias)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\CredentialStore.ps1"
try {
    $bytes = Read-LumaByteCredential -Alias $Alias
    $output = [Console]::OpenStandardOutput()
    $output.Write($bytes, 0, $bytes.Length)
    $output.Flush()
} catch { [Console]::Error.WriteLine('Credential unavailable or unreadable; reimport under the same Windows account.'); exit 1 }
finally { if ($bytes) { [Array]::Clear($bytes, 0, $bytes.Length) } }
