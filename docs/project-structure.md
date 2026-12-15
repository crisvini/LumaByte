# Project Structure

LumaByte uses one npm package with explicit frontend, backend, and shared-code boundaries.

```text
src/
  web/             React entry point, page, theme, fonts, and global styles
  server/          Fastify app/API, state store, device runtime/state adapter,
                   credential reader, safe diagnostics, PoC CLI, and LAN discovery
  shared/          Device, lighting, group, preset, and command contracts
tests/
  unit/            Vitest contracts, persistence, API support, logger, and health tests
  web/             React Testing Library component tests
  e2e/             Playwright smoke tests
  *.test.ts        Node.js API, device-runtime, and PoC regression tests
  ManagementScript.Tests.ps1  Windows task-manager checks without task registration
scripts/           DPAPI helpers, TypeScript launchers, and Windows task management
docs/              Consolidated plan, physical evidence, API details, testing
```

The browser and server share normalized contracts from `src/shared`. RGB is canonical in those contracts; DP24 HSV encoding stays inside the server profiles. Raw Tuya Data Points, protocol identity, LAN credentials, and physical-device configuration stay in `src/server` or the user's Local AppData directory; the web contracts do not expose those values.

Vite builds the frontend to `dist/web`. TypeScript builds the backend and Node.js tests to `dist`. Production Fastify serves both the built frontend and API at `127.0.0.1:4780`; development uses a separate Vite server and backend at `127.0.0.1:4781`. Data is fixed at `%LOCALAPPDATA%\LumaByte\development` or `%LOCALAPPDATA%\LumaByte\production`. The runtime rejects data-directory overrides so the modes cannot share a path.

The JSON store persists device registrations, groups, presets, favorites, preferences, and server settings using a single writer, an atomic primary file, and a validated backup. Production imports known PoC registrations without copying secrets. DPAPI CurrentUser blobs remain in the existing credential directory. Rotating logs live in each mode's `logs` subdirectory.

`DeviceRuntime` keeps one read-only Tuya client per registration, uses the Ethernet-bound discovery helper to revalidate a moved device, and retains the public UUID while the private address changes. The client reads on connection and reconnect; no lighting write path is wired in Phase 3. DP24 HSV is converted to canonical RGB inside `state-adapter.ts`; unknown or incomplete state remains `null`.
