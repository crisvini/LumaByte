<p align="center">
  <img src="public/assets/logo.png" alt="LumaByte logo" width="220" />
</p>

<h1 align="center">LumaByte</h1>

<p align="center">
  Private, local-first control for Tuya-compatible lighting devices on your home network.
</p>

---

## What it does

LumaByte provides one responsive interface for discovering, organizing, monitoring, and controlling registered lamps over the local network and compatible RGB keyboards over USB HID. The React workspace uses layered glass surfaces, local Geist fonts, and accessible controls. A Fastify server supplies the API and dispatches explicit commands through the separate existing Tuya and keyboard execution paths.

The application is designed for one Windows user profile and one authorized Ethernet network. Its HTTP server binds only to `127.0.0.1`; browsers and local tools connect on the same computer while device discovery and communication stay on the LAN.

## Features

- Discover compatible devices on the authorized Ethernet interface and register them with a user-chosen alias.
- View online status, known lighting state, and mixed values across a group or temporary selection.
- Control power, RGB color, brightness, lighting mode, and relative color temperature.
- Create ordered groups containing Tuya lamps, compatible RGB keyboards, or both. Device bookmarks remain separate from lighting presets.
- Issue individual or collective commands to a device, saved group, temporary selection, or all registered devices.
- Keep per-device command order, coalesce unsent slider updates, reconcile uncertain writes through state reads, and report each member's result independently.
- Import existing PoC registrations into production without copying credential material.

Mixed groups share RGB color while keeping lamp and keyboard outcomes independent. The deployed Stage 7 profile remains bounded temporary whole-board RGB for the registered Ghoul MK2 revision `0103`: nonblack channel values 0–255, at most two frames within 3,000 ms. The Stage 8 development profile reuses the verified `0x12` RGB frame family at a 100 ms cadence for sustained static color and LumaByte-rendered Rainbow, Breathing, Pulse, Color Cycle, and Custom Sequence effects. Software effects change the whole-board color; per-key travel and native effects are unqualified. Static red was physically observed for approximately one minute, and a short Rainbow run used the real development API and received an owner-reported visual observation. Neither result is long-duration or production qualification. A mixed-group shared color transitions a Stage 8 keyboard to sustained static while retaining its saved LumaByte effect for later selection. Native firmware effects and their settings remain unavailable because their configuration writes and safe restoration are unqualified. Saved keyboard configurations survive application storage restarts, but startup and reconnect never replay lighting writes; a saved configuration must be explicitly applied. Protocol acknowledgements, lamp state confirmations, and owner visual observations remain separate. See the [Stage 5 implementation record](docs/research/stage-5-mixed-group-control.md), [Stage 6 capability validation](docs/research/mancer-ghoul-mk2-capability-validation.md), [Stage 7 release validation](docs/research/stage-7-release-validation.md), and [Stage 8 lighting validation](docs/research/stage-8-lighting-validation.md).

Commands are reported as requested, pending, confirmed, failed, unavailable, unsupported, or superseded. HTTP acceptance and a device acknowledgement alone do not count as physical confirmation; LumaByte waits for a matching read or device event where available.

## Architecture

```text
Browser UI (React, Vite, Ant Design)
             │  loopback HTTP
             ▼
Fastify API and normalized contracts
             ├── Local state store and rotating logs
             └── Mixed Command Coordinator
                    ├── DeviceRuntime: existing Tuya clients and ordered lamp queues
                    └── PeripheralManager: dedicated USB HID keyboard path
                           │                              │
                           ▼                              ▼
                    Registered LAN lamps           Compatible keyboards
```

The Fastify API dispatches mixed group operations through the Mixed Command Coordinator. It uses the existing `DeviceRuntime` clients and ordered Tuya queues for lamps, and the dedicated `PeripheralManager` transport and queue for keyboards. The two execution systems keep separate command results. The browser and backend share public contracts from `src/shared`. Public state uses normalized device IDs and RGB color. Private device identities, network addresses, Local Keys, raw protocol payloads, and driver errors stay inside the local backend and protected user data. The Data Point adapter contains protocol-specific mappings; startup and reconnect read state only and never replay lighting commands.

The development frontend and backend run separately. Production serves the compiled frontend and API from one Fastify process. Both modes bind to loopback and use separate data directories.

## Requirements

- Windows 11 with Windows PowerShell 5.1 or later.
- The portable Node.js 24 installation at `%LOCALAPPDATA%\LumaByte\tools\node-v24.24.0-win-x64`.
- npm 11 from that portable Node.js distribution.
- LAN access to the registered devices from the authorized Ethernet interface.

Do not add the portable installation to the machine-wide `PATH`. Use a process-local path in PowerShell:

```powershell
$nodeHome = Join-Path $env:LOCALAPPDATA 'LumaByte\tools\node-v24.24.0-win-x64'
$env:PATH = "$nodeHome;$env:PATH"
node --version
npm --version
```

## Configure and run

Create the ignored local configuration files from the checked-in examples:

```powershell
Copy-Item .env.example .env.development
Copy-Item .env.production.example .env.production
```

The examples set development to API port `4781` and production to `4780`; both use `127.0.0.1`. These files contain runtime settings, not device credentials. They are excluded from Git by `.gitignore`.

To exercise the Stage 8 lighting candidate in development, set `LUMABYTE_PERIPHERAL_MODE=advanced-lighting` in `.env.development`, then run `npm run dev`. This mode is rejected in production configuration. It owns the keyboard's verified whole-board RGB transport while active. The production example and deployed Stage 7 task remain unchanged. Native effects, device brightness/speed/direction controls, and automatic restoration on backend startup or keyboard reconnect are unavailable.

Production keyboard support is opt-in through `LUMABYTE_PERIPHERAL_MODE` in the ignored `.env.production`. `disabled` keeps the USB subsystem stopped, `read-only` enables discovery and registration without HID lighting writes, `temporary-rgb` permits a single explicit frame, and `qualified-rgb` permits only the qualified two-frame, three-second temporary operation. The checked-in production example defaults to `disabled`; the deployed installation uses `qualified-rgb`. Startup and reconnect remain read-only in every mode. After changing this local setting, restart through `scripts/lumabyte.ps1 -Action Restart`. To recover lamp-only service, set the local mode to `disabled` and restart; the v2 storage and lamp registrations remain intact. See the [Stage 7 release record](docs/research/stage-7-release-validation.md) for the protected backup and recovery procedure.

Install the locked dependencies and start development:

```powershell
npm ci
npm run dev
```

The development UI is at `http://127.0.0.1:5173`; its backend is at `http://127.0.0.1:4781`. The development launcher rebuilds the backend as needed.

Build and run the production bundle locally:

```powershell
npm run build
npm start
```

Open `http://127.0.0.1:4780`. Fastify serves the generated web application and API from the same process. Development and production data remain separate under `%LOCALAPPDATA%\LumaByte\development` and `%LOCALAPPDATA%\LumaByte\production`.

## Local API

The API is rooted at `/api/v1` and is available only through loopback.

| Method and route | Purpose |
| --- | --- |
| `GET /health` | Service and storage health |
| `GET /state` | Normalized devices, groups, presets, preferences, runtime state, and command results |
| `POST /discover` | Start a bounded LAN discovery scan |
| `POST /commands` | Submit an individual or collective lighting command |
| `POST /devices`, `PATCH /devices/:id`, `DELETE /devices/:id` | Register, edit, or remove a device registration |
| `POST /peripherals`, `PATCH /peripherals/:id`, `DELETE /peripherals/:id` | Register, edit, or remove a keyboard registration |
| `POST /groups`, `PATCH /groups/:id`, `DELETE /groups/:id` | Manage groups and membership |
| `POST /presets`, `PATCH /presets/:id`, `DELETE /presets/:id` | Manage saved lighting states |
| `POST /rgb-presets`, `PATCH /rgb-presets/:id`, `DELETE /rgb-presets/:id` | Manage color-only RGB presets |
| `POST /peripherals/:id/lighting` | Explicitly apply a saved or custom static/effect keyboard configuration |
| `POST /keyboard-lighting-presets`, `PATCH /keyboard-lighting-presets/:id`, `DELETE /keyboard-lighting-presets/:id` | Save, favorite, rename, and remove keyboard lighting configurations |
| `PATCH /preferences` | Update user preferences |

Collective commands resolve each unique registered device once and return independent member outcomes under one command ID. A full individual queue returns HTTP `503`; collective outcomes remain independent when one member is unavailable or cannot accept a command. Command history is bounded without evicting active work. The UI treats HTTP `202` as an acknowledgement that a request was accepted, not proof that a lamp changed.

## Data and security

- Production HTTP listens only on `127.0.0.1`. LumaByte does not add CORS, HTTPS, firewall rules, authentication, or LAN exposure.
- Discovery and Tuya device traffic use the authorized local Ethernet network. Cloud access is not part of device control.
- Development and production state and logs are stored separately under the current user's Local AppData directory.
- Local Keys and DPAPI CurrentUser credential blobs stay outside the repository. The credential helpers protect Local Keys with Windows DPAPI.
- Production may import existing device registrations, but it does not copy key material or DPAPI blobs into the project.
- Startup and reconnect perform reads only. Lighting writes happen only after an explicit user command.
- The Windows management pipe grants read/write access only to the current Windows account SID. It does not grant access to Everyone, Authenticated Users, or local user groups. The account SID allows the interactive console and Session 0 task to communicate, so other processes running as that same account can also use the fixed management protocol.
- Never put Local Keys, cloud credentials, session secrets, full physical device IDs, or machine-specific device records in source, arguments, environment variables, logs, screenshots, documentation, or Git.

The local JSON store validates registrations and references, uses a single writer, and maintains an atomic primary file with a validated backup. Rotating logs avoid private identity data and raw device payloads.

Schema v3 retains keyboard lighting selections and reusable configurations across browser reloads and backend restarts. Saved state is configuration only; startup and reconnection remain read-only and do not issue HID lighting commands. `scripts/rollback-state-v3.ps1` can prepare an offline v2-compatible state projection while preserving the complete v3 snapshot. It refuses to run while the owned task or port `4780` listener is active and never stops the task itself.

## Windows background task

The optional `LumaByte` Task Scheduler task runs Node directly from the checkout where it was installed. It uses the current user's `AtLogon` trigger, `Password` logon type, and limited privileges, and can run whether the user is signed in or not. Task Scheduler securely stores the Windows account password. LumaByte asks for it only in a hidden local PowerShell prompt; never enter or send it in chat, a file, an argument, or a log.

Run task actions from the checkout that should own the installation:

| Action | Behavior |
| --- | --- |
| `Install` | Create a missing Password/AtLogon background task. |
| `Reconfigure` | Verify LumaByte task ownership, current health, and both devices; then migrate or repair the task for this checkout. |
| `Status` | Read task settings, process/listener ownership, loopback health, and registered/online device counts. It does not change the task or lighting state. |
| `Start` / `Stop` / `Restart` | Manage the owned task. Background stop requests a graceful local shutdown and verifies that the task-owned listener exits. |
| `Remove` | Stop and remove the owned task. Application data and DPAPI credentials are retained. |

`Reconfigure` preserves the current task definition in memory for recovery and requests the account password locally. For migration from another checkout, it checks that no lighting command is requested or pending, both before task changes and immediately before stopping. It uses Task Scheduler to stop the owned old task because that server still has its original pipe permissions; this does not guarantee application-level graceful shutdown. Future stops of the replacement use the restricted management pipe. Keep lighting controls idle throughout migration because the read-only command checks do not lock out new requests.

The replacement is accepted only after verifying this checkout's launcher and working directory, Password/AtLogon configuration, Session 0, ownership of port `4780`, health, and both devices' known online state. If verification fails, the manager attempts to restore the previous task definition and running state. Recovery of a Password task reuses the account credential held from the same local secure prompt, because exported task XML does not contain the password. Temporary password BSTR memory is zeroed after each registration, and the secure input is disposed after migration or recovery. Application data, backups, and DPAPI credentials are retained.

The production task runs from the permanent `main` checkout. Stage 7 built and deployed the validated Ghoul MK2 release from commit `7f19bc6`; the installed task definition and credentials were preserved. Final checks confirmed Password/AtLogon execution in Session 0, ownership of the healthy loopback port `4780` listener, both lamps online with known state, and the registered keyboard connected with the bounded temporary RGB capability enabled. The complete production evidence and exact release commit are in the [Stage 7 release record](docs/research/stage-7-release-validation.md). Automated migration and rollback checks use mocked Task Scheduler operations and a temporary synthetic checkout; they do not depend on retained phase worktrees or change the installed task.

To inspect the installation without changing it:

```powershell
.\scripts\lumabyte.ps1 -Action Status
```

To install or migrate an authorized production task to the permanent checkout, open PowerShell in that checkout and run:

```powershell
.\scripts\lumabyte.ps1 -Action Reconfigure
```

Enter the Windows account password only in the local hidden PowerShell prompt. After the command completes, run `Status` and confirm `backgroundConfigured`, `taskOwnsListener`, `health`, and `onlineDevicesWithKnownState`.

## CLI and maintenance

The existing PoC CLI remains available for LAN discovery and read-only inspection:

```powershell
npm run poc -- discover
npm run poc -- inspect --device "your-alias"
```

Replace `your-alias` with the alias already configured on this computer. Do not put a full physical device ID or Local Key in a command. Credential storage and import helpers are under `scripts/` and use local protected data.

## Verification

```powershell
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

`npm test` runs frontend unit/component tests, Node backend and CLI regressions, the fictional-key DPAPI helper checks, and Windows management-script checks with mocked Task Scheduler operations. The Windows named-pipe tests use temporary pipe names and restricted-token checks. Playwright uses explicitly simulated API fixtures; E2E results are not physical device evidence. No production migration is run by the test suite.

The documented production device sessions distinguish read/event confirmation from visual confirmation. Accessibility and responsive review results, performance measurements, known limits, and test evidence are recorded in the phase documents rather than presented as guarantees. See [Testing](docs/testing.md), [Phase 7 stabilization](docs/phase-7-stabilization.md), and [Project structure](docs/project-structure.md).

## Repository map

```text
src/web/       React interface, controls, theme, and local API client
src/server/    Fastify API, local store, runtime clients, queues, discovery, and adapters
src/shared/    Normalized contracts shared by browser and server
scripts/       Portable launchers, DPAPI helpers, named-pipe host, and Task Scheduler manager
tests/         Unit, integration, PowerShell, and simulated browser tests
docs/          Architecture, phase records, validation, and design evidence
```

The MVP is integrated on `main`. See the [consolidated plan](docs/lumabyte-plan.md) for the scope and design history.

The authorized network is selected from active physical Ethernet interfaces by its configured private subnet and prefix. LumaByte binds discovery and lamp TCP connections to the selected current IPv4 address, and closes and recreates clients after address changes. Ambiguous matching interfaces are rejected. Reconnection and rediscovery do not replay lighting commands.

The real Ghoul MK2 adapter uses a dedicated Windows HID subsystem and a DPAPI CurrentUser-protected identity key stored separately for development and production. Only a keyed fingerprint is used for registration matching. The production task uses the packaged x64 helper in Session 0. Production supports explicit temporary RGB only for the registered revision `0103`, within the documented bounded profile. Effects, lighting-off, persistence, and per-key control remain unavailable. See the [Stage 7 release validation](docs/research/stage-7-release-validation.md) for production evidence and rollback.
