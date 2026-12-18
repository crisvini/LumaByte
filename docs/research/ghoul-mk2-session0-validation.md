# Ghoul MK2 Session 0 read-only validation

## Status

The owner reported successful completion of the authorized physical validation on December 17, 2026. The temporary Task Scheduler task returned `0x0` and was removed.

The validation reported actual Session 0 execution, discovery of the supported Ghoul MK2 collection, and successful vendor handle open and close without sending HID reports. The validator checks the expected USB revision, interface, vendor usage, and parsed HID report capabilities, then rediscovers the supported collection after closing the handle. This is a capability check, not a byte-for-byte comparison of the raw report descriptor.

The owner reported that the keyboard remained operational and its lighting remained unchanged. This read-only access result does not validate any lighting command, effect, persistence, or concurrent use with other RGB software.

This procedure opens and closes the verified vendor HID collection. The helper sends no HID reports and reads no HID reports. It does not change keyboard lighting or touch the existing production task, service, application data, or device configuration.

The manager and transport are implemented as an isolated backend subsystem and are not started by normal service startup. The one-shot validation entry point below is the only executable path in this stage that opens the collection.

## Build the production-compatible artifacts

Use the portable Node.js 24 and npm installation described in the README. Keep PATH changes process-local.

```powershell
$nodeDirectory = Join-Path $env:LOCALAPPDATA 'LumaByte\tools\node-v24.24.0-win-x64'
$env:PATH = "$nodeDirectory;$env:PATH"
& (Join-Path $nodeDirectory 'npm.cmd') run build
```

Open an x64 Native Tools for Visual Studio PowerShell with the Windows SDK, then run:

```powershell
$nodeDirectory = Join-Path $env:LOCALAPPDATA 'LumaByte\tools\node-v24.24.0-win-x64'
$env:PATH = "$nodeDirectory;$env:PATH"
& (Join-Path $nodeDirectory 'npm.cmd') run build:native:ghoul
```

The helper is packaged at `dist/native/ghoul-hid/ghoul-hid.exe`, outside the static web root. The build script requires the x64 MSVC environment, uses the inbox SetupAPI/HID/CfgMgr32 APIs, statically links the MSVC runtime, checks that report I/O APIs are absent, and verifies the PE machine type. No Node native add-on or global installation is required.

## Run only in a separately approved validation environment

1. Leave the installed production Password/AtLogon task and its checkout untouched. Do not stop, restart, reconfigure, or migrate the production service. Keep the production `127.0.0.1:4780` listener running.
2. Close GHOUL, OpenRGB, and other software that could own the keyboard. Do not unplug, reset, or reconfigure the keyboard as part of this procedure.
3. Create a separate, temporary Task Scheduler task for the validation executable. Configure it for the same Windows account/profile as the production task, select **Run whether user is logged on or not**, and use **Password** logon. Do not select the option that avoids storing the password, and do not use S4U or InteractiveToken. Enter the password only in Task Scheduler's local secure prompt.
4. Set the action to the portable `node.exe` with the single argument `dist/src/server/peripherals/session0-validation.js`; set **Start in** to the repository root. No password, Local Key, physical HID path, or device identifier belongs in the action arguments.
5. Run the temporary task once. The process validates x64 Node/helper architecture and requires helper Session ID 0, enumerates the exact revision and vendor collection, checks the parsed HID descriptor capabilities, opens the handle, checks that Windows closed it successfully, and rediscovers the supported collection before exiting. Its only success output is a sanitized pass line. A nonzero exit reports a normalized failure code.
6. Confirm the temporary task completed and the helper process exited. Before and after the run, type normally in an ordinary application and visually confirm the existing GHOUL lighting remains unchanged. These are owner observations; automated fixture tests cannot establish them.
7. Remove only the temporary validation task after recording sanitized results. Do not change the production task or service.

Record only whether the context was Session 0, whether the helper opened and closed successfully, whether normal typing remained functional, and whether the owner observed unchanged lighting. Do not record account names, SIDs, USB paths, serials, descriptors, machine-specific identifiers, or driver details.

If the context is not Session 0, or discovery/open fails, preserve the failure code and stop. Do not broaden permissions, change drivers, or switch task logon type to make the test pass. Keep keyboard integration disabled until the owner reviews the result.

PnP removal tracking uses `CM_Register_Notification` for the selected device instance, with a bounded periodic enumeration check as a fallback. The callback only marks the connection for cleanup; it performs no blocking HID operation. [Microsoft CM_Register_Notification](https://learn.microsoft.com/en-us/windows/desktop/api/cfgmgr32/nf-cfgmgr32-cm_register_notification), [Microsoft CM_NOTIFY_ACTION](https://learn.microsoft.com/en-us/windows/win32/api/cfgmgr32/ne-cfgmgr32-cm_notify_action).

## Stage 7 production-task validation — 2026-12-18

The owner separately authorized Stage 7 production integration and temporary restarts. The installed task definition was inspected read-only and left unchanged: the owned task remained AtLogon/Password for the same Windows account/profile used by DPAPI CurrentUser. Its production Node process and packaged x64 `ghoul-hid.exe` ran in Session 0 and the task-owned listener remained bound only to `127.0.0.1:4780`.

With `LUMABYTE_PERIPHERAL_MODE=read-only`, the actual production composition loaded the protected production identity key, opened and matched the connected registered Ghoul MK2 revision `0103` vendor collection, and reported the keyboard connected. The helper stayed alive under the task in Session 0. No HID lighting report was sent during this access gate. Both Tuya lamps were online with known state. A later shutdown/restart after the startup-read regression confirmed both lamp states returned read-only and that the keyboard identity reconnected without replay. The production color-write and visual results are recorded separately in the [Stage 7 release validation](stage-7-release-validation.md).
