Add-Type -AssemblyName System.Security
function Save-LumaByteCredential {
    param([ValidateSet('bulb-1','bulb-2')][string]$Alias, [Security.SecureString]$Key, [string]$Directory = (Join-Path $env:LOCALAPPDATA 'LumaByte\credentials'))
    $ptr = [IntPtr]::Zero; $bytes = $null; $cipher = $null; $temp = $null
    try {
        $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Key)
        $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
        if ($plain -cnotmatch '^[\x21-\x7e]{16}$') { throw 'Local Key must contain exactly 16 printable ASCII characters without spaces.' }
        $bytes = [Text.Encoding]::ASCII.GetBytes($plain); $plain = $null
        $cipher = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
        [IO.Directory]::CreateDirectory($Directory) | Out-Null
        $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
        $acl = New-Object Security.AccessControl.DirectorySecurity
        $acl.SetAccessRuleProtection($true, $false)
        $acl.SetOwner($sid)
        $rule = New-Object Security.AccessControl.FileSystemAccessRule($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
        $acl.AddAccessRule($rule)
        (Get-Item -LiteralPath $Directory).SetAccessControl($acl)
        $target = Join-Path $Directory "$Alias.dpapi"
        $temp = Join-Path $Directory ([guid]::NewGuid().ToString('N') + '.tmp')
        [IO.File]::WriteAllBytes($temp, $cipher)
        if ([IO.File]::Exists($target)) { $backup = $temp + '.bak'; try { [IO.File]::Replace($temp, $target, $backup) } finally { if ([IO.File]::Exists($backup)) { [IO.File]::Delete($backup) } } } else { [IO.File]::Move($temp, $target) }
    } finally {
        if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
        if ($bytes) { [Array]::Clear($bytes, 0, $bytes.Length) }
        if ($cipher) { [Array]::Clear($cipher, 0, $cipher.Length) }
        if ($temp -and [IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
    }
}
function Read-LumaByteCredential {
    param([ValidateSet('bulb-1','bulb-2')][string]$Alias, [string]$Directory = (Join-Path $env:LOCALAPPDATA 'LumaByte\credentials'))
    $cipher = [IO.File]::ReadAllBytes((Join-Path $Directory "$Alias.dpapi"))
    try { return ,([Security.Cryptography.ProtectedData]::Unprotect($cipher, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)) }
    finally { [Array]::Clear($cipher, 0, $cipher.Length) }
}


