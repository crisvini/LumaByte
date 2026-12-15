# LumaByte Phase 3 — Local Backend Design

## Intent

Build the local production backend that serves the existing React application, exposes the Phase 3 metadata and device-state API, keeps the two existing Tuya lamps connected on the authorized LAN, persists application data under the mode-specific Local AppData directory, and can run independently of a browser through Windows Task Scheduler.

The API gives the later interface a stable local contract while keeping device credentials, raw Tuya identifiers, protocol payloads, and HSV wire values inside the backend.

## Goals

- Serve the built Vite application and `/api/v1/*` from one Fastify process bound only to `127.0.0.1` in production; keep Vite development separate on port 5173 and the development API on 4781.
- Implement typed health/state, discovery, device, group, preset, favorite, and preference endpoints with validation and one safe error shape.
- Import the existing PoC device registration into production once, retain DPAPI CurrentUser credentials in their existing location, and make no duplicate device entries.
- Use one `@open-tuya/local` client per device for initial reads, event updates, automatic reconnect, and read-only state normalization. Never replay or issue lighting writes in this phase.
- Persist versioned JSON with validation, a single writer, same-directory atomic replacement, and recovery from a valid backup.
- Restrict discovery to the configured authorized Ethernet interface; keep stable application device IDs when a lamp changes IP.
- Provide local rotating diagnostics and Windows lifecycle commands without putting Windows passwords in chat, scripts, process arguments, or repository files.
- Replace the JavaScript development and production launchers with strict TypeScript launchers where Node 24 can run the typed source directly; ensure successful backend recompilation restarts the dev server.

## Non-goals

- No individual lighting commands, command endpoint, device-control implementation, group execution, aggregate command state, or final control interface. These belong to Phases 4–6.
- No accounts, authentication, sessions, HTTPS, CORS, LAN interface, cloud client, firewall changes, or internet-disconnection test.
- No SQLite, ORM, persistence framework, or new data-storage dependency.
- No reset or unlink operation and no physical lighting writes.

## Constraints

- Use the installed portable Node.js 24.24.0, npm 11, Fastify 5, strict TypeScript, PowerShell, and the existing `@open-tuya/local` client and DPAPI helpers.
- Use `@fastify/static` 11.0.0, which the official compatibility table maps to Fastify 5.
- Keep source, interface copy, logs, docs, and commit messages in English.
- Never expose local keys, DPAPI blobs, device IDs, raw data-point payloads, or machine-specific device records in API responses, static output, logs, source, or Git.
- Preserve all accepted PoC behavior and Phase 2 frontend/theme work.

## Approaches considered

1. **Keep the PoC CLI as the runtime and add HTTP around it.** This reuses code, but mixes interactive test behavior with a long-running service and gives API state no authoritative persistence boundary. It does not fit unattended startup.
2. **Add a second local service or database-backed daemon.** This separates concerns but introduces another process or storage dependency, contrary to the single-process plan and the user's no-overengineering constraint.
3. **Extend the existing Fastify scaffold with focused runtime modules and JSON persistence.** This keeps the approved package layout, reuses profiles, the exact-interface discovery path, DPAPI helpers, and the client library, and creates one state authority. This is the selected approach.

## Architecture

Fastify owns HTTP lifecycle, request guards, endpoint schemas/validation, static serving, and error mapping. A backend service composes a versioned JSON store, a read-only device runtime, discovery, a sanitized logger, and health diagnostics. The service and store are injectable so endpoint and recovery tests use temporary directories and simulated clients; real device access is only used by the production runtime.

The existing shared `Device`, `Group`, `Preset`, capability, and RGB contracts remain the public model. Public device IDs are stable application UUIDs. Private registration records map them to the PoC alias and physical Tuya identity on disk only. Discovery candidates receive short-lived random opaque tokens; the API never returns a Tuya ID, LAN product key, host address, local key, DPAPI blob, or raw data point. The two supported aliases continue to use the existing verified profiles.

The normalized state adapter maps DP20 power, DP21 mode, DP22 white brightness, DP23 relative temperature, and DP24 wire HSV. HSV is decoded only inside the server adapter and converted to canonical RGB channel values, including its value/brightness component. Unsupported, incomplete, or inconsistent reports yield an explicit `null` state instead of invented values. Device availability begins as `unknown`, then reflects client connection status and the last read/event. Startup and reconnect only read; no path in this phase calls `writeDataPoints`.

One mode-specific JSON snapshot stores registered devices, groups, presets, preferences (including favorite device IDs), and safe server settings. Production alone can import existing PoC registration data; import is idempotent by private Tuya identity and does not copy credential material. A single serialized writer validates snapshots, writes and flushes a same-directory temporary file, rotates a validated backup, then atomically replaces the primary. Startup validates both primary and backup. When only the backup is valid, recovery first preserves the unreadable primary under a `.corrupt` filename, then promotes the validated backup and continues with mutations enabled. If neither file is valid, storage is degraded and data mutations are blocked. Development and production paths remain `%LOCALAPPDATA%\LumaByte\development` and `%LOCALAPPDATA%\LumaByte\production`.

The existing discovery parser and product/identity checks are extended to maintain bounded discovery on the configured Ethernet address and subnet only. Discovery is serialized. A verified announcement for a known identity updates only its private host/protocol registration; a changed host replaces that device's single client and triggers a fresh read. `@open-tuya/local` handles connection retry/backoff. The API never returns rejected/unverified devices as registerable candidates.

Production registers `@fastify/static` for the built assets, serves `index.html` and browser routes from the same process, keeps API 404s as JSON, sets no-cache state headers, and installs no CORS plugin. A global guard validates Host against localhost/127.0.0.1 on the configured port, rejects external Origin and cross-site fetches, and requires the exact local Origin plus `application/json` for mutations. Logs use safe event codes and rotate at three files of 2 MiB each.

The Task Scheduler script uses absolute paths to the portable Node executable and compiled backend, a hidden background process, limited privileges, ignore-new instance policy, no execution timeout, three one-minute restart attempts, and battery operation. Installation prefers AtStartup under the same Windows identity that owns DPAPI; when password-backed startup cannot be registered, it offers AtLogon with InteractiveToken. Password entry, if needed, occurs only in the local Windows prompt. Remove verifies task ownership and preserves application data. Start waits for health; Stop waits for the port to release.

## HTTP contract

- `GET /api/v1/health` returns service identity/version, mode, storage health, and availability counts without secrets.
- `GET /api/v1/state` returns `bootId`, monotonic `revision`, normalized devices/capabilities/state, groups, presets, favorite device IDs, and preferences with `Cache-Control: no-store`.
- `POST /api/v1/discover` accepts an empty JSON object, runs one bounded scan, and returns only safe candidate IDs, names, models, and supported protocol information.
- `POST /api/v1/devices` registers a recent candidate; `PATCH /api/v1/devices/:id` changes its display name; `DELETE` removes the local registration and its metadata references without affecting Smart Life or the physical lamp.
- `POST`, `PATCH /:id`, and `DELETE /:id` for groups and presets update metadata only. Group membership and preset states are validated against registered devices and proven ranges.
- `PATCH /api/v1/preferences` updates favorite device IDs (the initial supported preference). `favorites` in the state response is derived from that preference. No route accepts a lighting command.
- Errors use `{ error: { code, message } }`; validation, not-found, conflict, unavailable storage, and internal failures map consistently to 400, 404, 409, 503, and 500.

All mutations require a JSON body (including `{}` for deletes), the exact local origin, and the active loopback Host. CORS remains disabled. Read routes accept no Origin or a local Origin and reject external Origin and cross-site `Sec-Fetch-Site`.

## Unresolved implementation choices

None. Choose concise endpoint fields and file/module boundaries from existing TypeScript contracts, keep tests deterministic through injected dependencies, and keep physical validation read-only.
