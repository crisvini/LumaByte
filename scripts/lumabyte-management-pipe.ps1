param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^LumaByte-\d+$')]
    [string]$PipeName,

    [Parameter(Mandatory = $true)]
    [ValidateRange(1, [int]::MaxValue)]
    [int]$ParentProcessId
)

$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading.Tasks;

public static class LumaByteManagementPipeHost
{
    private static PipeSecurity CreateSecurity()
    {
        using (var identity = WindowsIdentity.GetCurrent())
        {
            if (identity.User == null) throw new InvalidOperationException("The current Windows account SID is unavailable.");
            var security = new PipeSecurity();
            security.SetAccessRuleProtection(true, false);
            security.AddAccessRule(new PipeAccessRule(identity.User, PipeAccessRights.ReadWrite, AccessControlType.Allow));

            var rules = security.GetAccessRules(true, true, typeof(SecurityIdentifier));
            if (!security.AreAccessRulesProtected || rules.Count != 1)
                throw new InvalidOperationException("The management pipe ACL is not restricted to one explicit account SID.");
            var rule = (PipeAccessRule)rules[0];
            var required = PipeAccessRights.ReadWrite;
            var permitted = required | PipeAccessRights.Synchronize;
            if (!rule.IdentityReference.Equals(identity.User) || rule.AccessControlType != AccessControlType.Allow || rule.IsInherited ||
                (rule.PipeAccessRights & required) != required || (rule.PipeAccessRights & ~permitted) != 0)
                throw new InvalidOperationException("The management pipe ACL does not match the authorized account policy.");
            return security;
        }
    }

    private static NamedPipeServerStream CreateServer(string pipeName)
    {
        return new NamedPipeServerStream(pipeName, PipeDirection.InOut, 1, PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous, 1024, 1024, CreateSecurity(), HandleInheritability.None);
    }

    public static void Run(string pipeName, int parentProcessId)
    {
        using (var parent = Process.GetProcessById(parentProcessId))
        {
            var stopped = new TaskCompletionSource<bool>();
            parent.EnableRaisingEvents = true;
            parent.Exited += delegate { stopped.TrySetResult(true); };
            Task.Run(delegate
            {
                try
                {
                    var input = Console.In.ReadLine();
                    if (input == null || input == "CLOSE") stopped.TrySetResult(true);
                }
                catch { stopped.TrySetResult(true); }
            });

            var stopRequested = false;
            var readySent = false;
            while (!stopped.Task.IsCompleted)
            {
                using (var server = CreateServer(pipeName))
                {
                    if (!readySent)
                    {
                        Console.Out.WriteLine("READY");
                        Console.Out.Flush();
                        readySent = true;
                    }
                    var connect = server.WaitForConnectionAsync();
                    if (Task.WhenAny(connect, stopped.Task).GetAwaiter().GetResult() != connect) return;
                    connect.GetAwaiter().GetResult();

                    using (var writer = new StreamWriter(server, Encoding.ASCII, 1024, true) { AutoFlush = true })
                    {
                        var request = new byte[6];
                        var count = 0;
                        var validLine = false;
                        var deadline = DateTime.UtcNow.AddSeconds(3);
                        while (count < request.Length)
                        {
                            var remaining = deadline - DateTime.UtcNow;
                            if (remaining <= TimeSpan.Zero) break;
                            var read = server.ReadAsync(request, count, request.Length - count);
                            var timedOut = Task.Delay(remaining);
                            var completed = Task.WhenAny(read, timedOut, stopped.Task).GetAwaiter().GetResult();
                            if (completed != read) break;
                            var bytesRead = read.GetAwaiter().GetResult();
                            if (bytesRead == 0) break;
                            count += bytesRead;
                            if (request[count - 1] == (byte)'\n')
                            {
                                validLine = count == 5 && Encoding.ASCII.GetString(request, 0, count) == "STOP\n";
                                break;
                            }
                        }
                        if (stopped.Task.IsCompleted) return;
                        if (count == request.Length) validLine = false;
                        if (validLine && !stopRequested)
                        {
                            stopRequested = true;
                            writer.WriteLine("OK");
                            Console.Out.WriteLine("STOP");
                            Console.Out.Flush();
                        }
                        else
                        {
                            writer.WriteLine("ERR");
                        }
                    }
                }
            }
        }
    }
}
'@

try {
    [LumaByteManagementPipeHost]::Run($PipeName, $ParentProcessId)
    exit 0
}
catch {
    $exception = $_.Exception
    $message = [regex]::Replace([string]$exception.Message, '[\r\n\t|]+', ' ')
    [Console]::Error.WriteLine(('ERROR|{0}|0x{1:X8}|{2}' -f $exception.GetType().Name, ($exception.HResult -band 0xffffffffL), $message))
    exit 1
}
