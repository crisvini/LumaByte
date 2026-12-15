# Phase 0 and 1 execution record

Date: 2026-12-15. This is a work in progress; no physical capability is established by the automated tests.

- Windows PowerShell 5.1; existing Node 22.4.0/npm 10.9.0. A portable Node 24.24.0 was downloaded from nodejs.org to `%LOCALAPPDATA%\LumaByte\tools`, SHA-256 checked against the published release manifest. Global PATH and existing installation were not changed.
- `@open-tuya/local` 0.2.2 declares Node >=22.12 and Tuya 3.1–3.5. Its author reports limited real-device testing. Version 3.1 reads alone do not establish that the key is correct. Its client reads automatically on connect; null-write reads are not enabled.
- The DPAPI CurrentUser store was exercised with fictional 16-character keys, including invalid input, rotation and directory ACL checks. Real credentials and device identities have not been observed by the agent.
- Active Ethernet and two Hyper-V virtual IPv4 interfaces were observed. Automatic discovery is blocked if any active non-loopback IPv4 address lies outside the authorized subnet. The library sends requests on all active interfaces and does not expose an interface filter.
- `bulb-1` (LED BULB W5K): firmware, LAN IP, protocol, DPs, physical capabilities and offline operation pending.
- `bulb-2` (Luminaria A60): firmware, LAN IP, protocol, DPs, physical capabilities and offline operation pending.
- The physical validation command is not yet implemented and sends no commands. All physical matrix entries, restoration, external change, offline operation, collective operation and recovery remain pending. Neither phase has met its exit criteria.

## Local preparation

Use the same Windows account for import and CLI. Run `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Import-LumaByteLocalKeys.ps1` and enter keys only in the masked prompts. A different Windows account or machine requires reimport.

Create `%LOCALAPPDATA%\LumaByte\poc-devices.json` locally, replacing placeholders with exact device IDs from the existing Tuya account. IDs and product identifiers are not Local Keys. Never put a Local Key in this file. `host` and `version` must only be supplied after the IP has been associated with that exact device, for example through the router DHCP table, and protocol is a candidate until verified. Product key is optional but checked if present. Set the authorized local address and actual netmask for the network; do not assume the example is valid.

```json
{
  "localAddress": "192.168.68.72",
  "netmask": "255.255.255.0",
  "devices": {
    "bulb-1": { "id": "FULL_DEVICE_ID_1", "host": "192.168.68.10", "version": "3.3" },
    "bulb-2": { "id": "FULL_DEVICE_ID_2", "host": "192.168.68.11", "version": "3.3" }
  }
}
```

The addresses and protocol in this example are placeholders, not observations. In a PowerShell session, prepend the portable Node directory to that session's PATH:

```powershell
$env:Path = "$env:LOCALAPPDATA\LumaByte\tools\node-v24.24.0-win-x64;$env:Path"
node --version
npm run poc -- discover
npm run poc -- inspect --device bulb-1
```

Do not disable the firewall or network interfaces to force discovery. Before a physical test, map the actual DPs using the device model and observed readings and obtain explicit authorization; read and restore the initial state. The current `validate` command reports that it is unavailable and does not write to devices.
