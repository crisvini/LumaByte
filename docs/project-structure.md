# Project Structure

LumaByte uses one npm package with explicit frontend, backend, and shared-code boundaries.

```text
src/
  web/             React entry point, device/group views, controls, management dialogs, theme, fonts, and styles
  server/          Fastify app/API, state store, device runtime, command queue,
                   state adapter, credential reader, PoC CLI, and LAN discovery
  shared/          Device, lighting, group, preset, command, and aggregate-state contracts
tests/
  unit/            Vitest contracts, color math, validation, API support, and health tests
  web/             React Testing Library component tests
  e2e/             Playwright tests using explicitly simulated local API fixtures
  *.test.ts        Node.js API, command runtime, and PoC regression tests
  ManagementScript.Tests.ps1  Windows task-manager checks without task registration
scripts/           DPAPI helpers, TypeScript launchers, and Windows task management
docs/              Consolidated plan, phase records, design system, screenshots, testing
```

The browser and server share normalized contracts from `src/shared`. RGB is canonical in those contracts and contains full-value color; the normalized state carries brightness separately in the device's native range while command inputs use percentages. DP24 HSV conversion and encoding stay inside `state-adapter.ts`. Raw Tuya Data Points, protocol identity, LAN credentials, and physical-device configuration stay in `src/server` or the user's Local AppData directory; the web contracts do not expose those values.

Vite builds the frontend to `dist/web`. TypeScript builds the backend and Node.js tests to `dist`. Production Fastify serves both the built frontend and API at `127.0.0.1:4780`; development uses a separate Vite server and backend at `127.0.0.1:4781`. Data is fixed at `%LOCALAPPDATA%\LumaByte\development` or `%LOCALAPPDATA%\LumaByte\production`. The runtime rejects data-directory overrides so the modes cannot share a path.

The JSON store persists device registrations, groups, presets, favorites, preferences, and server settings using a single writer, an atomic primary file, and a validated backup. Group references are validated and group membership may overlap. Production imports known PoC registrations without copying secrets. DPAPI CurrentUser blobs remain in the existing credential directory. Rotating logs live in each mode's `logs` subdirectory.

`DeviceRuntime` keeps one `@open-tuya/local` client per registration and uses that same client for reads and individual or collective command writes. Per-device queues preserve order, rate-limit intermediate updates to 150 ms, and coalesce obsolete unsent color/brightness adjustments. The command adapter writes only supported lighting DPs 20–24. Partial Data Point events merge with known values; replaced-connection events are ignored. State revisions include public runtime changes and command results. Startup/reconnect only read state and never replay commands. `aggregateLightingState` computes typed mixed states from normalized device records without losing each device's values. The React interface consumes these normalized snapshots through `src/web/api.ts` and `src/web/use-lumabyte.ts`; control and management components live under `src/web/components`.
