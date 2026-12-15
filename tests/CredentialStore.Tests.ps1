$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\..\scripts\CredentialStore.ps1"
$testDir = Join-Path $env:TEMP ('LumaByte-test-' + [guid]::NewGuid().ToString('N'))
try {
    $secure = ConvertTo-SecureString '0123456789abcdef' -AsPlainText -Force
    Save-LumaByteCredential -Alias 'bulb-1' -Key $secure -Directory $testDir
    $actual = Read-LumaByteCredential -Alias 'bulb-1' -Directory $testDir
    try {
        if ([Text.Encoding]::ASCII.GetString($actual) -cne '0123456789abcdef') { throw 'Round trip failed' }
        if ([Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes((Join-Path $testDir 'bulb-1.dpapi'))) -like '*0123456789abcdef*') { throw 'Credential stored in cleartext' }
    } finally { [Array]::Clear($actual, 0, $actual.Length) }
    $invalid = ConvertTo-SecureString 'too-short' -AsPlainText -Force
    $rejected = $false
    try { Save-LumaByteCredential -Alias 'bulb-1' -Key $invalid -Directory $testDir } catch { $rejected = $true }
    if (-not $rejected) { throw 'Invalid key accepted' }
    $actual = Read-LumaByteCredential -Alias 'bulb-1' -Directory $testDir
    try { if ([Text.Encoding]::ASCII.GetString($actual) -cne '0123456789abcdef') { throw 'Invalid rotation changed existing credential' } } finally { [Array]::Clear($actual, 0, $actual.Length) }
    $replacement = ConvertTo-SecureString 'fedcba9876543210' -AsPlainText -Force
    Save-LumaByteCredential -Alias 'bulb-1' -Key $replacement -Directory $testDir
    $actual = Read-LumaByteCredential -Alias 'bulb-1' -Directory $testDir
    try { if ([Text.Encoding]::ASCII.GetString($actual) -cne 'fedcba9876543210') { throw 'Rotation failed' } } finally { [Array]::Clear($actual, 0, $actual.Length) }
    $acl = Get-Acl -LiteralPath $testDir
    if (-not $acl.AreAccessRulesProtected -or @($acl.Access | Where-Object { $_.IdentityReference -ne [Security.Principal.WindowsIdentity]::GetCurrent().Name }).Count -ne 0) { throw 'Unexpected directory ACL' }
    'Credential store tests passed (fictional key).'
} finally { if (Test-Path -LiteralPath $testDir) { Remove-Item -LiteralPath $testDir -Recurse -Force } }

