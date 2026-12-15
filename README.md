# LumaByte

Local control for the owner's Tuya lamps over the LAN.

Phase 0 and Phase 1 are complete and approved. This branch establishes the Phase 2 project foundation. The current web page is intentionally minimal; device control remains in the existing CLI proof of concept until later phases are authorized.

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

Copy `.env.example` to `.env.development` for local work. Copy `.env.production.example` to `.env.production` for a production run. Both destination files are ignored by Git. Their mode launchers explicitly select development or production; the data directories are fixed separately under `%LOCALAPPDATA%\LumaByte`. Device identities and DPAPI blobs remain outside the repository.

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
```

`npm test` runs Vitest component and contract tests, the existing Node.js PoC regression suite, and the fictional-key PowerShell credential-store test. Playwright browser binaries may be installed once with `npx playwright install chromium`.

`npm start` starts the minimal Fastify loopback scaffold. `npm run preview` serves the production frontend build. The frontend and API are not yet connected; that work belongs to a later phase.

The PoC CLI and credential import commands use the existing local configuration and DPAPI CurrentUser store. Never place full device IDs or Local Keys in repository files, shell arguments, environment variables, or logs. Do not repeat physical lamp tests for this foundation phase.

## Project structure

See [Project Structure](docs/project-structure.md), [Testing](docs/testing.md), and the [consolidated development plan](docs/lumabyte-plan.md).
