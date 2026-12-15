# LumaByte

Local control for the owner's Tuya lamps over the LAN.

Phases 0–3 are complete. Phase 4 individual lighting control is implemented on `phase-4-individual-control` and pending review. The web page remains a foundation screen; the complete control interface is planned for Phase 6.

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

Copy `.env.example` to `.env.development` for local work. Copy `.env.production.example` to `.env.production` for a production run. Both destination files are ignored by Git. Development uses Vite at `http://127.0.0.1:5173` and the API at `http://127.0.0.1:4781`; production serves the built UI and API at `http://localhost:4780`. Both backend modes bind only to `127.0.0.1` and use separate data directories under `%LOCALAPPDATA%\LumaByte`.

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

Build and start production with `npm run build` and `npm start`, then open `http://localhost:4780`. Fastify serves the Vite build and API from one process. `npm run dev` keeps Vite separate and rebuilds/restarts the backend when server TypeScript changes.

## Local API

The backend exposes:

- `GET /api/v1/health` and `GET /api/v1/state`
- `POST /api/v1/discover`
- `POST /api/v1/commands` for one registered `device` target and the `power`, `color`, `brightness`, `mode`, and `temperature` actions
- `POST`, `PATCH /:id`, and `DELETE /:id` for `/devices`, `/groups`, and `/presets`
- `PATCH /api/v1/preferences`

A command request is `{ "target": { "type": "device", "deviceId": "<public UUID>" }, "action": { ... } }`. The server validates the discriminated action and returns HTTP 202 as `{ "commandId", "result" }`, then exposes updated bounded command results through `GET /api/v1/state`. Statuses distinguish requested, pending, confirmed, failed, unavailable, unsupported, and superseded. HTTP acceptance and a device ACK do not establish physical confirmation. If the per-device queue and result history are full, the API returns HTTP 503 without accepting the command.

RGB remains canonical in public contracts, with brightness independent of the RGB channels. HSV and DP20–24 encoding remain inside the server adapter. Private device identity, IP addresses, Local Keys, DPAPI blobs, raw payloads, and session data are not returned. Group commands and preset application are not implemented in Phase 4.

See [Phase 4 individual control](docs/phase-4-individual-control.md), [Phase 3 backend details](docs/phase-3-local-backend.md), and the [consolidated development plan](docs/lumabyte-plan.md).

## Windows startup task

The task is optional and has not been registered in this checkout. Run `scripts/lumabyte.ps1 -Action Install` locally to create it. Install first attempts an AtStartup task under the current Windows account and may show a local password prompt; if that is unavailable it creates an AtLogon task with an interactive token. The password is never passed through chat, script arguments, or repository files.

The other actions are `Remove`, `Start`, `Stop`, `Restart`, and `Status`. Remove preserves application data. Closing the browser does not stop the backend.

The PoC CLI and credential helpers retain their existing local configuration and DPAPI CurrentUser store. Production imports its registered device identities from the existing local PoC file without copying credential material. The backend reads and controls lamps over the authorized LAN using the DeviceRuntime connection. Startup/reconnect only read state and never replay commands. Do not place full device IDs or Local Keys in repository files, shell arguments, environment variables, logs, documentation, or build output.

## Project structure

See [Project Structure](docs/project-structure.md), [Testing](docs/testing.md), and the [consolidated development plan](docs/lumabyte-plan.md).
