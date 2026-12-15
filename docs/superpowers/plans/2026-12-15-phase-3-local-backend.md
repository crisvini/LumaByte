# Phase 3 Local Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the Phase 3 local Fastify backend, API, persistent state, read-only Tuya runtime, Windows lifecycle scripts, and documentation.

**Architecture:** Extend the existing Fastify app with injectable state, device, logger, and configuration services. Persist validated versioned JSON in mode-specific Local AppData, serve the production Vite build from Fastify, and keep Tuya identities/DPAPI credentials private to the backend.

**Tech Stack:** Node.js 24.24.0, npm 11, Fastify 5.12.10, `@fastify/static` 11.0.0, TypeScript 6 strict, `@open-tuya/local` 0.2.2, React/Vite, PowerShell 5.1, Node test runner, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-phase-3-local-backend-design.md` and `docs/lumabyte-plan.md`.

## Global Constraints

- HTTP must bind only to `127.0.0.1`; production port is 4780 and development API port is 4781.
- Keep Vite development separate on 127.0.0.1:5173 and serve the Vite build only in production.
- Use the existing portable Node.js 24 installation without changing global PATH.
- Never write or print Local Keys, DPAPI blobs, session material, raw Tuya payloads, full device IDs, or machine-specific device records outside their protected local storage.
- Keep DPAPI CurrentUser credentials in their existing location and use one `@open-tuya/local` client per device.
- Discovery remains on the authorized Ethernet interface; startup/reconnect never writes lighting commands.
- Preserve PoC, profiles, Data Point mappings, Phase 2 UI/theme, and dev/prod data isolation.
- Do not implement Phase 4 individual control, Phase 5 aggregate execution, or Phase 6 final UI.
- Store data under `%LOCALAPPDATA%\LumaByte\development` or `%LOCALAPPDATA%\LumaByte\production`, with atomic JSON writes and validated backup recovery.
- Rotate at most three local log files of 2 MiB each; do not add a storage framework, authentication, CORS, HTTPS, LAN exposure, or firewall rules.
- Use English for source, interface text, technical docs, and commits.

## Review Focus

- A corrupt primary file must preserve the unreadable original under a `.corrupt` name, recover from a valid backup, and allow validated mutations; test fallback and preservation in Task 2.
- A spoofed host/origin, cross-site fetch, wrong port, or non-JSON mutation must be rejected before route logic; test each in Task 1.
- An import or API mutation with duplicate identities or dangling device references must remain idempotent and valid; test import and group/favorite reference validation in Tasks 2–3.
- Missing or inconsistent DP20–24 values must yield explicit unknown state and never fabricated RGB/white values; test partial, malformed, and boundary HSV reports in Task 4.
- A candidate with wrong source, subnet, identity, or LAN product key must not register or move a client; test unauthorized discovery and stable-ID IP update in Task 4.

---

### Task 1: Production Server, Static UI, and Local Request Guards

**Files:**
- Modify: `.gitignore`, `package.json`, `package-lock.json`, `src/server/app.ts`, `src/server/index.ts`, `scripts/run-server.mjs`, `scripts/dev.mjs`, `tsconfig.tools.json`, `tests/server.test.ts`
- Create: `scripts/run-server.ts`, `scripts/dev.ts`, `src/server/dev-watch.ts`, `tests/server-security.test.ts`, `tests/server-startup.test.ts`, `tests/unit/dev-watch.test.ts`
- Delete: `scripts/run-server.mjs`, `scripts/dev.mjs`

**Interfaces:**
- `buildServer(options: BuildServerOptions): FastifyInstance` accepts mode/port plus injected service dependencies; optional arguments retain simple tests.
- `ApiError` has stable `statusCode`, `code`, and safe `message` fields and is serialized as `{ error: { code, message } }`.
- In production, `dist/web` is the static root and `/assets/*` maps only to its asset directory; browser routes serve `index.html`, API misses remain JSON 404s.
- The global request guard accepts only `localhost:<activePort>` or `127.0.0.1:<activePort>`, rejects external Origin and cross-site `Sec-Fetch-Site`, and requires local Origin plus `application/json` on mutations.

- [ ] **Step 1: Write failing server tests** for production index/assets, SPA fallback, API 404 JSON, wrong Host/port, external Origin, cross-site fetch, mutation content type/Origin, and the `EADDRINUSE` diagnostic.
- [ ] **Step 2: Run** `npm run test:poc`; confirm the new server expectations fail for missing static/API behavior or guards.
- [ ] **Step 3: Add** exact dependency `@fastify/static@11.0.0`; implement production static registration, typed errors, safe not-found handling, request guards, and loopback-only startup/shutdown.
- [ ] **Step 4: Replace** JavaScript launchers with TypeScript. `run-server.ts` selects mode and loads compiled backend. `dev.ts` starts Vite and a TypeScript watch compiler, restarting the API only after a successful backend compile; it terminates child processes on shutdown.
- [ ] **Step 5: Run** `npm run test:poc`, `npm run typecheck`, and `npm run lint`; confirm all pass.
- [ ] **Step 6: Commit** as `feat: serve production UI through local Fastify backend`.

### Task 2: Versioned JSON Store and PoC Import

**Files:**
- Create: `src/server/state-store.ts`, `src/server/state-schema.ts`, `src/server/poc-import.ts`, `tests/unit/state-store.test.ts`, `tests/unit/poc-import.test.ts`
- Modify: `src/shared/contracts.ts`, `src/server/runtime-config.ts`, `tsconfig.server.json`, `vitest.config.ts`

**Interfaces:**
- `AppSnapshot` contains `schemaVersion: 1`, `revision`, private device registrations, groups, presets, `preferences: { favoriteDeviceIds: string[] }`, and `{ mode, host, port }` server configuration. Do not duplicate favorites in a second stored field.
- `StateStore.open(options): Promise<StateStore>` validates the primary and backup and exposes `snapshot`, `health`, `update(mutator)`, and `close()`.
- `update(mutator: (current: AppSnapshot) => AppSnapshot): Promise<AppSnapshot>` serializes writers, validates references, increments revision, writes/flushes a same-directory temporary file, preserves a valid backup, and atomically replaces the primary. If only the backup validates, preserve the corrupt primary as a `.corrupt` file before promoting the backup; mutations then remain enabled.
- `importPocRegistration(snapshot, poc): AppSnapshot` merges only missing identities and is idempotent; production imports from the existing Local AppData PoC file, development does not.
- Private registration has a stable public UUID, alias, and private physical Tuya identity/network details; it contains no key or DPAPI blob.

- [ ] **Step 1: Write failing tests** for valid round-trip, invalid schema rejection, serialized concurrent updates, revision increments, primary/backup rotation, corrupt-primary preservation plus valid-backup promotion, and import idempotence without credential copying.
- [ ] **Step 2: Run** `npm run test:web`; confirm the store/import tests fail because these services are absent.
- [ ] **Step 3: Implement** runtime snapshot validation, serialized atomic writes, backup validation/recovery, degraded/read-only health state, and production-only PoC import.
- [ ] **Step 4: Run** `npm run test:web`, `npm run typecheck`, and `npm run lint`; confirm all pass.
- [ ] **Step 5: Commit** as `feat: persist validated backend state atomically`.

### Task 3: Typed Metadata API and Normalized State Responses

**Files:**
- Create: `src/server/api.ts`, `src/server/api-validation.ts`, `tests/api.test.ts`, `tests/api-validation.test.ts`
- Modify: `src/server/app.ts`, `src/shared/contracts.ts`, `src/shared/capabilities.ts`, `tests/server.test.ts`

**Interfaces:**
- `registerApi(server, services)` registers the Phase 3 routes and returns no lighting-command route.
- `GET /api/v1/state` returns `{ bootId, revision, devices, groups, presets, favorites, preferences }` using existing shared contracts, with `Cache-Control: no-store`; `favorites` is derived from `preferences.favoriteDeviceIds`.
- Device create accepts `{ candidateId, name }`; device patch accepts `{ name }`; delete accepts `{}`. Candidate tokens are temporary opaque IDs and public device IDs remain stable across IP changes.
- Group create accepts `{ name, deviceIds }`; patch accepts a nonempty subset of those fields; delete accepts `{}`. All device references must exist and be unique.
- Preset create accepts `{ name, category, state }`; patch accepts a nonempty subset; delete accepts `{}`. State ranges must fit the existing verified capabilities.
- Preference patch accepts `{ favoriteDeviceIds }`; returned favorites are the validated favorite device IDs. This is the initial supported preference; do not invent UI preferences before the interface phase.
- All route errors use the Task 1 error shape and map validation, not-found, conflict, and storage failure to 400/404/409/503.

- [ ] **Step 1: Write failing route tests** for every listed endpoint, response shapes, malformed bodies, unknown IDs, dangling/duplicate references, duplicate candidate registration, no-cache state, and absence of private identity fields.
- [ ] **Step 2: Run** `npm run test:poc`; confirm the new API expectations fail because the routes and validators are absent.
- [ ] **Step 3: Implement** route schemas/validators and metadata-only CRUD through the single state store; keep delete bodies as `{}` and reject invalid or empty PATCH bodies.
- [ ] **Step 4: Run** `npm run test:poc`, `npm run typecheck`, and `npm run lint`; confirm all pass.
- [ ] **Step 5: Commit** as `feat: add typed local metadata API`.

### Task 4: Authorized Discovery and Read-Only Device Runtime

**Files:**
- Create: `src/server/device-runtime.ts`, `src/server/state-adapter.ts`, `src/server/credential-reader.ts`, `tests/device-runtime.test.ts`, `tests/state-adapter.test.ts`
- Modify: `src/server/discovery.ts`, `src/server/app.ts`, `src/server/index.ts`, `src/server/profiles.ts`, `src/server/poc-import.ts`, `tests/discovery.test.ts`, `tests/profiles.test.ts`

**Interfaces:**
- `DeviceRuntime` starts one client per persisted registration, subscribes to `onDataPoints`, reads initial state, tracks availability/last-seen time, and closes clients and timers on shutdown.
- `discover()` serializes one bounded scan on the configured active Ethernet address/mask and returns sanitized candidates with short-lived opaque tokens; no IP or Tuya ID is returned.
- `normalizeDataPoints(alias, points): LightingState | null` maps the proven DP20–24 contract; DP24 HSV is decoded and converted to canonical RGB, with HSV never crossing into shared contracts.
- `CredentialReader.read(alias): Promise<Buffer>` obtains key bytes from the existing DPAPI helper through a hidden PowerShell child whose arguments contain only the alias; buffers are cleared after use and failures are sanitized.
- A matching verified announcement may update the private host/protocol and replace that device's client under its existing stable application UUID; the new client performs a read only.

- [ ] **Step 1: Write failing tests** for RGB and HSV brightness conversion, white state normalization, unknown/incomplete/malformed reports, availability transitions, one client per device, event updates, reconnect without writes, wrong-interface/source/product announcements, discovery busy bounds, credential-unavailable diagnostics, and stable public ID after IP update.
- [ ] **Step 2: Run** `npm run test:poc`; confirm state/runtime tests fail for missing modules and verify discovery tests expose any incomplete boundary behavior.
- [ ] **Step 3: Implement** read-only normalization, DPAPI child integration, authorized-interface discovery, ephemeral candidate map, initial reads/events, reconnect handling, and lifecycle cleanup. No code path may call `writeDataPoints`.
- [ ] **Step 4: Run** `npm run test:poc`, `npm run typecheck`, and `npm run lint`; confirm all pass.
- [ ] **Step 5: Commit** as `feat: read lamp state over authorized local LAN`.

### Task 5: Safe Rotating Logs and Health Diagnostics

**Files:**
- Create: `src/server/local-logger.ts`, `src/server/health.ts`, `tests/unit/local-logger.test.ts`, `tests/unit/health.test.ts`
- Modify: `src/server/app.ts`, `src/server/index.ts`, `src/server/device-runtime.ts`, `src/server/runtime-config.ts`

**Interfaces:**
- `LocalLogger` records only fixed event codes, safe counts, mode, and coarse device aliases; it never serializes requests, private registration data, driver errors, keys, IDs, or payloads.
- `createRotatingLogger(directory, { maxBytes = 2 * 1024 * 1024, files = 3 })` rotates by size and waits for pending writes on close.
- Health reports app/version/mode, storage readiness/recovery, and online/offline/unknown counts. Device outages do not make storage unavailable; occupied port, degraded storage, and unavailable credentials have concise diagnostics.

- [ ] **Step 1: Write failing tests** for size-based rotation/retention, write serialization, flush on close, redaction-by-allowlist, storage degradation, per-device credential failure, and offline/unknown counts.
- [ ] **Step 2: Run** `npm run test:web`; confirm logger/health tests fail because these services are absent.
- [ ] **Step 3: Implement** bounded rotating local logs and health composition; map `EADDRINUSE` to a safe port diagnostic and never terminate the port owner.
- [ ] **Step 4: Run** `npm run test:web`, `npm run typecheck`, and `npm run lint`; confirm all pass.
- [ ] **Step 5: Commit** as `feat: add safe local diagnostics and rotating logs`.

### Task 6: Windows Task Scheduler Lifecycle

**Files:**
- Create: `scripts/lumabyte.ps1`, `tests/ManagementScript.Tests.ps1`
- Modify: `README.md`, `docs/testing.md`

**Interfaces:**
- `scripts/lumabyte.ps1 -Action` supports `Install`, `Remove`, `Start`, `Stop`, `Restart`, and `Status`.
- Paths resolve absolutely to Local AppData's portable Node 24 executable, the compiled `dist/src/server/index.js`, application working directory, and mode-specific data directory.
- Task Scheduler runs the portable Node process directly with `scripts/run-server.ts production`; that TypeScript launcher loads the compiled entry point so the task owns the backend process.
- The task uses the current Windows account, limited run level, `IgnoreNew`, no execution limit, three one-minute restarts, and battery operation. Install prefers AtStartup with password logon using only the local interactive prompt; if unavailable, it offers AtLogon with InteractiveToken.
- Remove verifies the task description/ownership and leaves app data intact. Start waits for the loopback health route; Stop waits for the configured port to release. Browser close is unrelated to task lifetime.
- Status prints task trigger/principal/last run, port/health, and log location without device records.

- [ ] **Step 1: Write failing tests** for script action validation, absolute paths, task settings/principal selection, ownership-checked remove, fallback behavior, health wait, port-release wait, and sanitized status.
- [ ] **Step 2: Run** `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File tests/ManagementScript.Tests.ps1`; confirm checks fail because the lifecycle script is absent.
- [ ] **Step 3: Implement** idempotent task creation and six actions; keep credentials out of script text, command arguments, and stored files. Use the Task Scheduler's local credential prompt only when password-backed startup is needed.
- [ ] **Step 4: Run** the management script tests and `scripts/lumabyte.ps1 -Action Status`; do not register or remove a real task as part of automated tests.
- [ ] **Step 5: Commit** as `feat: add Windows task lifecycle commands`.

### Task 7: Documentation, PoC Regression, and Acceptance Verification

**Files:**
- Modify: `AGENTS.md`, `README.md`, `docs/lumabyte-plan.md`, `docs/project-structure.md`, `docs/testing.md`
- Test: all existing and new tests, plus Playwright smoke coverage.

**Interfaces:**
- Documentation marks Phase 3 as the current implemented phase, lists the exact API/runtime commands, Task Scheduler actions, storage paths, security boundaries, and read-only device diagnostics.
- Phase 4 and later remain explicitly not implemented; Phase 1 physical evidence remains separate from this phase's physical read-only evidence.

- [ ] **Step 1: Update** AGENTS, README, consolidated plan, and technical docs; preserve the Phase 0–2 history and state exactly which command routes do not exist.
- [ ] **Step 2: Run** `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, and `npm run test:e2e` with the portable Node process-local PATH.
- [ ] **Step 3: Run** compiled production server on loopback and verify the built UI, every API method, Host/Origin rejection, state persistence across restart, and API health. Sanitize command output to omit machine identifiers.
- [ ] **Step 4: Run** a read-only authorized discovery and DP20–24 state read for both existing real lamps; record physical results separately from automated simulations and issue no lighting writes.
- [ ] **Step 5: Run** the Task Scheduler script's non-mutating status path; report if actual task registration would require a local Windows password prompt or unavailable privilege.
- [ ] **Step 6: Search** tracked source, docs, logs, API samples, and build output for full IDs/credentials/raw payloads; inspect `git status` and the final diff.
- [ ] **Step 7: Commit** as `docs: document Phase 3 local backend and operations`.
- [ ] **Step 8: Push** `main` with the approved Phase 2 fast-forward and push `phase-3-local-backend` to GitHub, leaving Phase 3 unmerged for review.
