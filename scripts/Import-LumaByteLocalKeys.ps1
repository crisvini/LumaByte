$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\CredentialStore.ps1"
foreach ($device in @(@{Alias='bulb-1'; Name='LED BULB W5K'}, @{Alias='bulb-2'; Name='Luminaria A60'})) {
    try {
        $key = Read-Host "Local Key for $($device.Alias) ($($device.Name))" -AsSecureString
        Save-LumaByteCredential -Alias $device.Alias -Key $key
        Write-Host "$($device.Alias): credential saved."
    } catch { Write-Error "$($device.Alias): credential not saved. $($_.Exception.Message)"; exit 1 }
    finally { if ($key) { $key.Dispose(); $key = $null } }
}
