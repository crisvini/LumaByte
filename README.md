# LumaByte

Local control for the owner's Tuya lamps over the LAN.

Phases 0–6 are integrated into `main`. Phase 7 stabilization is complete on the existing `phase-7-stabilization` branch and is ready for review. The owner migrated the startup task through the local secure password prompt and confirmed automatic background startup after a real sign-out/sign-in. No Phase 8 is planned. See [Phase 7 stabilization](docs/phase-7-stabilization.md) for the task result investigation, evidence, and remaining limits.

## Requirements

- Windows 11 with PowerShell 5.1 or later.
- The portable Node.js 24 LTS installation at `%LOCALAPPDATA%\LumaByte\tools\node-v24.24.0-win-x64`.
- npm 11, included with the portable Node.js distribution.

Use Node.js in the current PowerShell process without changing the global Windows PATH:

```powershell
$nodeHome = Join-Path $env:LOCALAPPDATA 'LumaByte\tools\node-v24.24.0-win-x64'
$env:PATH = "$nodeHome;$env:PATH"
node --version
npm --version
npm ci
```

Copy `.env.example` to `.env.development` for local work. Copy `.env.production.example` to `.env.production` for a production run. Both destination files are ignored by Git. Development uses Vite at `http://127.0.0.1:5173` and the API at `http://127.0.0.1:4781`; production serves the built UI and API at `http://127.0.0.1:4780`. Both backend modes bind only to `127.0.0.1` and use separate data directories under `%LOCALAPPDATA%\LumaByte`.

## Commands

```powershell
npm run dev
npm run build
npm start
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run poc -- discover
npm run poc -- inspect --device bulb-1
powershell.exe -NoProfile -File scripts/lumabyte.ps1 -Action Status
```

`npm test` runs Vitest, the Node.js PoC and backend suites, the fictional-key PowerShell credential-store test, and non-mutating Windows task-manager checks. `npm run test:e2e` runs the Playwright frontend smoke tests. Run commands with the portable Node installation shown above.

Build and start production with `npm run build` and `npm start`, then open `http://127.0.0.1:4780`. Fastify serves the Vite build and API from one process. `npm run dev` keeps Vite separate and rebuilds/restarts the backend when server TypeScript changes.

## Local API

The backend exposes:

- `GET /api/v1/health` and `GET /api/v1/state`
- `POST /api/v1/discover`
- `POST /api/v1/commands` for `device`, `group`, temporary `selection`, and `all` targets; actions include power, RGB color, brightness, mode, relative temperature, and stored lighting presets/favorites
- `POST`, `PATCH /:id`, and `DELETE /:id` for `/devices`, `/groups`, and `/presets`
- `PATCH /api/v1/preferences`

A command request combines a target with an action. Group, selection, and all requests resolve to unique registered devices; one collective `commandId` carries independent member results. The server returns HTTP 202 and exposes updated bounded results through `GET /api/v1/state`. Member statuses distinguish requested, pending, confirmed, failed, unavailable, unsupported, and superseded; aggregate results can be `partial`. HTTP acceptance and a device ACK do not establish physical confirmation. Existing per-device queues preserve ordering between individual and collective commands. If an individual command cannot enter its full queue, the API returns HTTP 503; collective queue failures are recorded per member while other members continue.

RGB remains canonical in public contracts, with brightness independent of the RGB channels. HSV and DP20–24 encoding remain inside the server adapter. Private device identity, IP addresses, Local Keys, DPAPI blobs, raw payloads, and session data are not returned. Lighting presets and favorites store explicit white or RGB states; device bookmarks remain separate. Group membership changes and temporary target selection do not change lighting. See [Phase 5 collective control](docs/phase-5-collective-control.md).

See [Phase 5 collective control](docs/phase-5-collective-control.md), [Phase 4 individual control](docs/phase-4-individual-control.md), [Phase 3 backend details](docs/phase-3-local-backend.md), and the [consolidated development plan](docs/lumabyte-plan.md).

## Phase 6 interface

The built application provides a Light Mode Liquid Glass workspace with device and group browsing, temporary multi-device selections, contextual lighting controls, editable HEX and RGB colors, SVG bulb visuals, discovery and registration, and device/group/preset/favorite management. State comes from the existing `/api/v1` API; the interface does not create a second device-control path. HTTP 202 is shown as Requested until the device state or event confirms the command.

Production UI and API share the loopback server at `http://127.0.0.1:4780`. To start the built application from PowerShell without changing the global PATH:

```powershell
$nodeHome = Join-Path $env:LOCALAPPDATA 'LumaByte\tools\node-v24.24.0-win-x64'
$env:PATH = "$nodeHome;$env:PATH"
npm start
```

The Phase 6 E2E screenshots use explicitly simulated fixtures and are available in [docs/screenshots/phase-6](docs/screenshots/phase-6/). Physical and simulated evidence, including the restoration limitation from the authorized UI session, is recorded separately in [Phase 6 interface validation](docs/phase-6-interface.md) and [Testing](docs/testing.md).

Phase 7 reduced the initial JavaScript bundle and completed the WCAG 2.2 AA automated audit and responsive review while preserving the Light Mode Liquid Glass interface. Simulated final screenshots are in [docs/screenshots/phase-7](docs/screenshots/phase-7/). A real sign-out/sign-in confirmed automatic startup without a visible terminal, Password logon, session 0, task ownership of the healthy port 4780 listener, and two devices online with known state. The latest `0x800710E0` is consistent with an ignored duplicate trigger under `IgnoreNew`, but exact event history is unavailable because Task Scheduler Operational logging is disabled. Earlier task termination initiators and the one-candidate discovery incident also remain unknown. Details and measurements are in [Phase 7 stabilization](docs/phase-7-stabilization.md).

## Windows startup task

The `LumaByte` task runs at the current user's `AtLogon` trigger with Task Scheduler's `Password` logon type and limited privileges. It runs whether the user is logged on or not, so Node has no interactive desktop or visible console window. Task Scheduler stores the Windows account password. `Install` and `Reconfigure` request it in the local PowerShell console with hidden `Read-Host -AsSecureString` input; the password is never saved in a file or passed on an external command line. The same Windows account and user profile preserve DPAPI CurrentUser access. The task references the checkout from which it was installed; keep that checkout and its production build available.

The existing installation was migrated and validated after a real sign-out/sign-in. See [Phase 7 stabilization](docs/phase-7-stabilization.md) for the observed status and the unavailable Task Scheduler history behind `0x800710E0`.

To migrate a legacy InteractiveToken task from this Phase 7 worktree, open PowerShell in the worktree and run:

```powershell
.\scripts\lumabyte.ps1 -Action Reconfigure
.\scripts\lumabyte.ps1 -Action Status
```

`Reconfigure` checks the task owner, current health, and both registered devices through read-only API calls. It then disables and stops the existing task, registers the Password/AtLogon task, starts it, and checks Task Scheduler's process ID against the only port 4780 listener. It also checks loopback health and both devices' known online states. If registration or verification fails, it restores the previous task definition and running state from an in-memory XML backup; application data and DPAPI credentials are not modified. If Scheduler prevents restoration, the script reports that and provides recovery instructions. The command never falls back to an interactive task.

The other actions are `Remove`, `Start`, `Stop`, `Restart`, and `Status`. Start and Restart require the background configuration. Background Stop and Restart ask the running server to close through its local process-management pipe, then wait for Task Scheduler and port 4780 to stop. Migration stops the legacy Interactive task through Task Scheduler. Remove preserves application data. Closing the browser does not stop the backend. `Status` reports the logon type, whether the task is in background mode, Task Scheduler process ownership, process session, port ownership, health, and read-only device counts.

The PoC CLI and credential helpers retain their existing local configuration and DPAPI CurrentUser store. Production imports its registered device identities from the existing local PoC file without copying credential material. The backend reads and controls lamps over the authorized LAN using the DeviceRuntime connection. Startup/reconnect only read state and never replay commands. Do not place full device IDs or Local Keys in repository files, shell arguments, environment variables, logs, documentation, or build output.

## Project structure

See [Project Structure](docs/project-structure.md), [Testing](docs/testing.md), and the [consolidated development plan](docs/lumabyte-plan.md).
