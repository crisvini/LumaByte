# Phase 3 — Local Backend

Phase 3 was approved and `phase-3-local-backend` is integrated into `main`. This document preserves the original Phase 3 scope and verification. The backend serves the production Vite build and API from one Fastify process bound to `127.0.0.1:4780`. Development stays separate: Vite uses `127.0.0.1:5173` and the API uses `127.0.0.1:4781`.

At the Phase 3 exit point, the backend provided metadata operations and read-only lamp state, with no lighting-command endpoint. Phase 4 added individual commands. Phase 5 extends that route to collective targets and per-member results while preserving the Phase 3 persistence, security, and network boundaries.

## API

All API responses use JSON. Mutations require the local `Origin`, `application/json`, and a JSON object; delete requests send `{}`. The request guard validates `Host`, `Origin`, and cross-site fetch metadata. CORS is disabled.

| Route | Body | Result |
| --- | --- | --- |
| `GET /api/v1/health` | — | Version, mode, storage status, device availability counts, and safe diagnostics. Returns 503 only when storage is degraded. |
| `GET /api/v1/state` | — | `{ bootId, revision, devices, groups, presets, favorites, preferences }`; `Cache-Control: no-store`. |
| `POST /api/v1/discover` | `{}` | Short-lived opaque candidates with alias, display name, model, and protocol. Network addresses and Tuya identities are omitted. |
| `POST /api/v1/devices` | `{ candidateId, name }` | Creates a stable public UUID and returns a normalized `Device`. Duplicate identities return 409. |
| `PATCH /api/v1/devices/:id` | `{ name }` | Updates the display name. |
| `DELETE /api/v1/devices/:id` | `{}` | Deletes the registration, removes its favorites, and removes it from groups that become empty. |
| `POST /api/v1/groups` | `{ name, deviceIds }` | Creates a group after validating unique registered device references. |
| `PATCH /api/v1/groups/:id` | Nonempty subset of `{ name, deviceIds }` | Updates group metadata and validates references. |
| `DELETE /api/v1/groups/:id` | `{}` | Deletes a group. |
| `POST /api/v1/presets` | `{ name, category, state }` | Creates a preset using the shared white or RGB lighting-state contract. |
| `PATCH /api/v1/presets/:id` | Nonempty subset of `{ name, category, state }` | Updates a preset after range validation. |
| `DELETE /api/v1/presets/:id` | `{}` | Deletes a preset. |
| `PATCH /api/v1/preferences` | `{ favoriteDeviceIds }` | Replaces the unique favorite-device list. |

Errors use `{ error: { code, message } }` with stable HTTP statuses: 400 validation, 403 local-request rejection, 404 missing resource, 409 duplicate registration, and 503 storage/runtime unavailability. Unknown device state is explicit as `null`. State is normalized to the shared contract; capabilities come from the proven lamp profiles. DP24 HSV conversion remains inside the server adapter, and the public color state uses canonical RGB.

No response contains full physical device IDs, local keys, DPAPI blobs, network addresses, raw Data Points, session material, or driver payloads. The SPA fallback serves browser routes while API misses remain JSON 404s.

## Persistence and credentials

Development writes only under `%LOCALAPPDATA%\LumaByte\development`; production writes only under `%LOCALAPPDATA%\LumaByte\production`. Each mode keeps a versioned `state.json`, validated `state.json.bak`, and rotating logs under its own `logs` directory. The single writer validates snapshots and references, flushes same-directory temporary files, and atomically replaces the primary. A valid backup recovers a damaged primary; if neither copy validates, the store reports degraded health and rejects mutations.

Production startup imports existing PoC registration data from `%LOCALAPPDATA%\LumaByte\poc-devices.json` idempotently. This file remains outside Git. The import copies device identity and authorized network configuration only; DPAPI credential blobs are not copied. Local Keys remain in their current DPAPI CurrentUser store and are read by the existing PowerShell helper under the running Windows account. The byte buffer is cleared after the client is created. An unavailable key marks only that lamp offline.

The logger writes allowlisted event codes, mode, optional coarse lamp alias, and bounded counts. It retains at most three 2 MiB files. It does not serialize requests, device identity, credentials, raw payloads, or driver errors.

## Device runtime and network boundary

The runtime keeps one `@open-tuya/local` client per registered device. The library performs the initial read and reconnect reads; Data Point events update the local cache. A bounded rediscovery scan uses the existing UDP discovery implementation, binds to the configured authorized Ethernet address, and accepts only matching device ID, source address, subnet, and pinned LAN product key. A changed private address updates the persisted private identity and recreates the client without changing the public UUID.

The runtime sends no lighting writes and does not replay commands on reconnect. Offline availability is distinct from cached state. Missing or malformed DP20–24 reports produce `state: null`; supported white reports normalize DP20–23, and DP24 HSV is converted to RGB including its value/brightness. No raw Tuya fields cross the API boundary.

HTTP stays on loopback. The backend does not enable CORS, trust proxy headers, expose LAN listeners, change firewall policy, or provide authentication, HTTPS, accounts, or sessions. Internet disconnection is not a test requirement.

## Windows Task Scheduler

`scripts/lumabyte.ps1 -Action` supports `Install`, `Remove`, `Start`, `Stop`, `Restart`, and `Status`. The task uses absolute paths to the portable Node 24 executable and compiled backend, runs under the current Windows account with limited privileges, ignores duplicate instances, restarts up to three times at one-minute intervals, and may run on battery.

The original Phase 3 installer preferred AtStartup with Password logon, then fell back to AtLogon with an interactive token when registration failed. That fallback caused a visible console window and was replaced during Phase 7. The current installer uses only AtLogon with Password logon under the same Windows account and profile, with Run whether user is logged on or not. The hidden `Read-Host -AsSecureString` prompt requests the password in the local PowerShell console for Task Scheduler's secure storage; failed registration does not fall back to InteractiveToken. `Reconfigure` safely migrates an owned legacy task and verifies the scheduler process, listener, health, and both devices through read-only checks. It keeps an in-memory task XML backup and restores the previous task configuration and running state if migration fails. The `Status` action is non-mutating. `Remove` verifies task ownership and preserves all application data; closing the browser does not stop Node. See [Phase 7 stabilization](phase-7-stabilization.md) for the migration command and current evidence.

The task was not registered during Phase 3 verification. The non-mutating `Status` action reported it as not installed. The owner can choose to run `Install` locally after reviewing this branch; that may require the local Windows password prompt.

## Verification evidence

Automated simulations and the read-only production check are recorded separately below and in [Testing](testing.md). No Phase 3 verification sends lighting writes.

The static-serving dependency is `@fastify/static` 11.0.0, listed by its [official compatibility table](https://github.com/fastify/fastify-static) for Fastify 5. Task registration uses Microsoft’s [ScheduledTasks PowerShell cmdlets](https://learn.microsoft.com/powershell/module/scheduledtasks/register-scheduledtask).

### Automated verification

On December 15, 2026, using the portable Node.js 24.24.0 and npm 11.21.3 installation:

- `npm ci` completed from the lockfile with no reported vulnerabilities.
- `npm test` passed: 24 Vitest tests, 36 Node tests, the fictional-key DPAPI store test, and the management-script test.
- `npm run typecheck`, `npm run lint`, `npm run build`, and `npm run test:e2e` passed. Playwright reported one passing Chromium smoke test.
- `scripts/lumabyte.ps1 -Action Status` and `tests/ManagementScript.Tests.ps1` passed without registering or removing a task.

The Vite build emitted the existing large-chunk advisory; the build succeeded. At this Phase 3 checkpoint, bundle optimization was deferred to Phase 7 and was completed there.

### Physical read-only verification

The compiled production server served the built UI with HTTP 200 at `http://localhost:4780`. The production health route reported storage ready, two lamps online, and none offline or unknown. The state endpoint contained two normalized known states. A bounded discovery scan returned one authorized candidate; the two existing PoC registrations remained imported without duplication.

After a graceful server shutdown and restart, health remained ready and the state endpoint again contained two registrations and two known states at the same persisted revision. The server released the port, and the local log recorded startup, connections, discovery completion, and shutdown using safe event codes.

This session sent no lighting writes, did not reset or unlink either lamp, and did not disconnect the internet. Physical identity values, addresses, credential material, and per-device records are intentionally omitted.

The scheduled task was not installed. Its non-mutating status was `NotInstalled`, the production port was released, and the owner may run `Install` locally after review if automatic startup is wanted.

## Phase 4 and Phase 5 follow-up

This document records the historical Phase 3 scope and verification. Phase 3 was subsequently approved and integrated into `main`. Phase 4 adds individual commands and Phase 5 adds collective execution using the existing DeviceRuntime connections and queues. Neither phase changes the documented Phase 3 storage, security, loopback, discovery, or lifecycle boundaries. See [Phase 4 individual control](phase-4-individual-control.md) and [Phase 5 collective control](phase-5-collective-control.md) for command contracts and separate verification evidence.
