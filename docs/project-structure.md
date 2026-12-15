# Project Structure

LumaByte uses one npm package with explicit frontend, backend, and shared-code boundaries.

```text
src/
  web/             React entry point, page, theme, fonts, and global styles
  server/          Fastify bootstrap, runtime config, PoC CLI, LAN discovery,
                   device profiles, Data Point mappings, and DPAPI integration
  shared/          Device, lighting, group, preset, and command contracts
tests/
  unit/            Vitest shared-contract and server-configuration tests
  web/             React Testing Library component tests
  e2e/             Playwright smoke tests
  *.test.ts        Existing Node.js PoC regression tests
scripts/           Windows credential helpers and development process launcher
docs/              Plan, physical evidence, testing, and project documentation
```

The browser and server share types from `src/shared`. Raw Tuya Data Points, protocol identity, LAN credentials, and physical-device configuration stay in `src/server` or the user's Local AppData directory; the web contracts do not expose those values.

Vite builds the frontend to `dist/web`. TypeScript builds the backend and existing Node.js tests to `dist`. Development data defaults to `%LOCALAPPDATA%\LumaByte\development`; production data defaults to `%LOCALAPPDATA%\LumaByte\production`. The existing PoC configuration and DPAPI credential store keep their established Local AppData locations.
