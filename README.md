# LumaByte

Local control for the owner's Tuya lamps over the LAN.

Phases 0–2 are complete. Phase 3 adds the local Fastify backend and metadata API; this branch is available for review. The web page remains a foundation screen. Lighting commands and the final control interface are not implemented.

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
- `POST`, `PATCH /:id`, and `DELETE /:id` for `/devices`, `/groups`, and `/presets`
- `PATCH /api/v1/preferences`

The API returns normalized device state and verified capabilities. Unknown device state is `null`; DP24 HSV stays inside the adapter and public color state uses RGB. Private device identity, IP addresses, Local Keys, DPAPI blobs, raw payloads, and session data are not returned. API deletes require the JSON body `{}`. There is no lighting-command route in Phase 3.

See [Phase 3 backend details](docs/phase-3-local-backend.md) for request shapes, storage, diagnostics, and the Windows task lifecycle.

## Windows startup task

The task is optional and has not been registered in this checkout. Run `scripts/lumabyte.ps1 -Action Install` locally to create it. Install first attempts an AtStartup task under the current Windows account and may show a local password prompt; if that is unavailable it creates an AtLogon task with an interactive token. The password is never passed through chat, script arguments, or repository files.

The other actions are `Remove`, `Start`, `Stop`, `Restart`, and `Status`. Remove preserves application data. Closing the browser does not stop the backend.

The PoC CLI and credential helpers retain their existing local configuration and DPAPI CurrentUser store. Production imports its registered device identities from the existing local PoC file without copying credential material. The backend reads lamps over the authorized LAN; Phase 3 does not issue lighting writes. Do not place full device IDs or Local Keys in repository files, shell arguments, environment variables, logs, documentation, or build output.

## Project structure

See [Project Structure](docs/project-structure.md), [Testing](docs/testing.md), and the [consolidated development plan](docs/lumabyte-plan.md).
