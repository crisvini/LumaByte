param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^LumaByte-\d+$')]
    [string]$PipeName
)

$ErrorActionPreference = 'Stop'
$expectedSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
$client = [System.IO.Pipes.NamedPipeClientStream]::new('.', $PipeName, [System.IO.Pipes.PipeDirection]::InOut)
try {
    $client.Connect(3000)
    $security = $client.GetAccessControl()
    $rules = @($security.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
    if (-not $security.AreAccessRulesProtected) { throw 'The pipe DACL allows inherited identities.' }
    if ($rules.Count -ne 1) { throw "Expected one pipe access rule; observed $($rules.Count)." }
    $rule = $rules[0]
    if ($rule.IdentityReference.Value -ne $expectedSid.Value) { throw 'The pipe grants access to an identity other than the current account.' }
    if ($rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow) { throw 'The current account pipe access rule is not an allow rule.' }
    $required = [System.IO.Pipes.PipeAccessRights]::ReadWrite
    $permitted = $required -bor [System.IO.Pipes.PipeAccessRights]::Synchronize
    if (($rule.PipeAccessRights -band $required) -ne $required -or ($rule.PipeAccessRights -band (-bnot $permitted)) -ne 0) {
        throw "The current account pipe rule contains unexpected rights: $($rule.PipeAccessRights)."
    }
    if ($rule.IsInherited) { throw 'The pipe access rule must be explicit.' }

    $writer = [System.IO.StreamWriter]::new($client, [System.Text.Encoding]::ASCII, 1024, $true)
    $reader = [System.IO.StreamReader]::new($client, [System.Text.Encoding]::ASCII, $false, 1024, $true)
    $writer.WriteLine('PING')
    $writer.Flush()
    if ($reader.ReadLine() -ne 'ERR') { throw 'The authorized account did not complete the harmless pipe probe.' }
}
finally {
    $client.Dispose()
}

Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;

public static class LumaByteRestrictedPipeProbe
{
    [StructLayout(LayoutKind.Sequential)]
    private struct SidAndAttributes
    {
        public IntPtr Sid;
        public uint Attributes;
    }

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool ConvertStringSidToSid(string stringSid, out IntPtr sid);
    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool CreateRestrictedToken(IntPtr existingToken, uint flags, uint disableSidCount,
        IntPtr sidsToDisable, uint deletePrivilegeCount, IntPtr privilegesToDelete, uint restrictedSidCount,
        ref SidAndAttributes sidsToRestrict, out IntPtr newToken);
    [DllImport("kernel32.dll")]
    private static extern IntPtr LocalFree(IntPtr memory);
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);

    public static void AssertCannotConnect(string pipeName)
    {
        IntPtr token = IntPtr.Zero;
        IntPtr restrictedToken = IntPtr.Zero;
        IntPtr guestsSid = IntPtr.Zero;
        try
        {
            if (!OpenProcessToken(Process.GetCurrentProcess().Handle, 0x000E, out token))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            if (!ConvertStringSidToSid("S-1-5-32-546", out guestsSid))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            var restrictedSid = new SidAndAttributes { Sid = guestsSid, Attributes = 0 };
            if (!CreateRestrictedToken(token, 0x1, 0, IntPtr.Zero, 0, IntPtr.Zero, 1, ref restrictedSid, out restrictedToken))
                throw new Win32Exception(Marshal.GetLastWin32Error());

            using (WindowsIdentity.Impersonate(restrictedToken))
            using (var client = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut))
            {
                try
                {
                    client.Connect(1500);
                    using (var writer = new System.IO.StreamWriter(client, System.Text.Encoding.ASCII, 1024, true))
                    using (var reader = new System.IO.StreamReader(client, System.Text.Encoding.ASCII, false, 1024, true))
                    {
                        writer.WriteLine("PING");
                        writer.Flush();
                        reader.ReadLine();
                    }
                    throw new InvalidOperationException("A restricted token connected to the account-only pipe.");
                }
                catch (UnauthorizedAccessException)
                {
                    return;
                }
                catch (System.IO.IOException error)
                {
                    if ((error.HResult & 0xFFFF) == 5) return;
                    throw;
                }
            }
        }
        finally
        {
            if (restrictedToken != IntPtr.Zero) CloseHandle(restrictedToken);
            if (token != IntPtr.Zero) CloseHandle(token);
            if (guestsSid != IntPtr.Zero) LocalFree(guestsSid);
        }
    }
}
'@

[LumaByteRestrictedPipeProbe]::AssertCannotConnect($PipeName)
Write-Output 'Current account is the only allowed pipe identity; a restricted token was denied.'
