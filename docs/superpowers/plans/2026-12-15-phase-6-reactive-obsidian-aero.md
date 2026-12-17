# Phase 6 — Reactive Obsidian Aero Interface Implementation Plan

> Historical Phase 6 plan. Its dark appearance requirements were superseded by the owner’s Light Mode only direction. The current product requirement is in [the design system](../../design-system.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Replace the Foundation ready page with the complete responsive LumaByte lighting interface backed by the existing local API.

**Architecture:** Keep the Fastify API and shared contracts authoritative. Add a typed relative-URL client and revision-aware snapshot hook, then compose focused React components for navigation, device/group surfaces, controls, and management. Reuse the existing aggregate helper, per-device command queues, and persisted metadata routes.

**Tech Stack:** Strict TypeScript, React 19, Ant Design 6.7.4, Ant Design Icons 6.3.4, Vite, Vitest/React Testing Library, and Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-phase-6-reactive-obsidian-aero-design.md`

## Global Constraints

- Use only Dark Mode with Ant Design `ConfigProvider`, `theme.darkAlgorithm`, `App` context, design tokens, and component tokens.
- Use local Geist and Geist Mono; no Tailwind, Bootstrap, Material UI, Three.js, WebGL, remote images, or unnecessary libraries.
- Production HTTP binds only to `127.0.0.1`; device communication and discovery remain on the authorized LAN.
- Preserve Phase 5 API contracts, per-device runtime clients and ordered queues, command coalescing, reconciliation, independent outcomes, and active history.
- Startup and reconnect stay read-only; never replay commands or defer commands for offline lamps.
- Return normalized public contracts only and keep private identities, IPs, keys, raw payloads, and driver errors out of frontend, API, and logs.
- Use English for code, interface text, comments, documentation, and commits. Do not start Phase 7.
- Physical lamp tests are authorized; preserve and restore initial state when possible and report read/event confirmation separately from visual confirmation.

## Review Focus

- A delayed snapshot from a prior `bootId` or lower revision must never replace newer state; test the snapshot hook with reordered responses.
- Polling and visibility changes must not overwrite an in-progress HEX/RGB or slider draft; test that an active edit survives a snapshot update.
- A collective command with an offline member must preserve each member result and continue controlling available members; test partial-result rendering with a simulated fixture.
- Empty registration, unknown state, and discovery failure must remain explicit and must not create positive or stale device visuals; test the relevant empty/error views.
- Narrow viewport and 200% zoom must keep controls keyboard-accessible without horizontal overflow; cover 390 px and 1024 px in Playwright and inspect screenshots.

---

### Task 1: Typed API and revision-aware state

**Files:**
- Create: `src/web/api.ts`
- Create: `src/web/use-lumabyte.ts`
- Create: `tests/web/api.test.ts`
- Create: `tests/web/use-lumabyte.test.tsx`

**Interfaces:**
- Consumes: shared contracts from `src/shared/contracts.ts` and `aggregateLightingState` from `src/shared/aggregate-state.ts`.
- Produces: `LumabyteApi` methods for snapshot, health, discovery, commands, device/group/preset mutations, and preference updates; `useLumabyte()` returns snapshot, health, refresh, loading/error state, and typed mutation methods.

- [x] Write tests proving relative URLs, normalized error handling, stale `(bootId, revision)` rejection, no overlapping poll, and visibility refresh. Active edit preservation is tested with the controls in Task 3 because drafts belong to the control component, not the polling hook.
- [x] Run `npm run test:web -- tests/web/api.test.ts tests/web/use-lumabyte.test.tsx`; expected: the new API/hook tests fail because those modules are not implemented yet.
- [x] Implement the client and hook with two-second visible-tab polling, request cancellation/sequence guards, mutation refresh, and no draft ownership in the polling layer.
- [x] Run `npm run test:web -- tests/web/api.test.ts tests/web/use-lumabyte.test.tsx`; expected: both focused test files pass. Then run `npm run test:web`; expected: all web tests pass.
- [x] Commit as `feat: add typed revision-aware web API client`.

### Task 2: Reactive Obsidian Aero shell and device visualization

**Files:**
- Create: `src/web/components/BulbVisual.tsx`
- Create: `src/web/components/DeviceCard.tsx`
- Create: `src/web/components/DeviceGrid.tsx`
- Modify: `src/web/App.tsx`
- Modify: `src/web/theme.ts`
- Modify: `src/web/styles/global.css`
- Test: `tests/web/app.test.tsx`

**Interfaces:**
- Consumes: `useLumabyte()` snapshot and `Device` / `Group` contracts.
- Produces: responsive shell, navigation, target summary, device cards, group cards, and `BulbVisual` driven only by confirmed `LightingState` plus explicit preview/pending flags.

- [x] Replace placeholder assertions with tests for branding, health, no devices, availability, card metadata, favorites, and preview/pending labels.
- [x] Run the focused component tests and confirm the placeholder fails the new product assertions.
- [x] Implement the shared token theme, dark ConfigProvider/App context, shell, accessible card actions, and CSS/SVG bulb with neutral offline/unknown/off state.
- [x] Run focused tests, typecheck, and lint.
- [x] Commit as `feat: build Reactive Obsidian Aero device interface`.

### Task 3: Targets, aggregate state, and lighting controls

**Files:**
- Create: `src/web/components/ControlPanel.tsx`
- Create: `src/web/components/TargetSummary.tsx`
- Create: `src/web/lighting.ts`
- Modify: `src/web/App.tsx`
- Modify: `src/web/styles/global.css`
- Test: `tests/web/controls.test.tsx`
- Test: `tests/web/lighting.test.ts`

**Interfaces:**
- Consumes: shared target, lighting, aggregate, and command result contracts; `useLumabyte()` commands; `aggregateLightingState`.
- Produces: individual/group/temporary-selection/all target commands, separately labeled per-attribute mixed states, synchronized ColorPicker/HEX/RGB, brightness and relative-temperature controls, explicit saved preset/favorite application, and partial member outcomes.

- [x] Write tests for target resolution, RGB/HEX synchronization, brightness-independent color, final slider flush, preservation of active drafts across polling, mixed attributes, pending/failed/partial outcomes, and available-member control.
- [x] Run `npm run test:web -- tests/web/controls.test.tsx tests/web/lighting.test.ts`; expected: new control tests fail against the placeholder implementation.
- [x] Implement local drafts, bounded intermediate sends with final-value flush, explicit statuses, and no average values.
- [x] Run `npm run test:web -- tests/web/controls.test.tsx tests/web/lighting.test.ts`; expected: both focused test files pass. Then run `npm run test:web`; expected: all web tests pass.
- [x] Commit the controls implementation in the incremental Phase 6 feature commits.

### Task 4: Device, group, preset, and favorite management

**Files:**
- Create: `src/web/components/ManagementDialogs.tsx`
- Create: `src/web/components/DiscoveryDrawer.tsx`
- Modify: `src/web/App.tsx`
- Test: `tests/web/management.test.tsx`

**Interfaces:**
- Consumes: discovery candidate and existing CRUD/preferences methods from `useLumabyte()`.
- Produces: discovery/registration, rename/removal, group create/edit/delete/membership, preset and lighting-favorite CRUD, and device-favorite toggling.

- [x] Write tests for each successful metadata flow and API failure, including no lighting command on selection/group edit and no secret/private fields in rendered UI.
- [x] Run focused tests and confirm expected failures.
- [x] Implement accessible Ant Design Form, Modal, Drawer, Select, Popover, Dropdown, confirmation, and feedback flows using existing routes only.
- [x] Run focused tests and full Vitest suite.
- [x] Commit the management implementation in the incremental Phase 6 feature commits.

### Task 5: Responsive accessibility, E2E, documentation, and release evidence

**Files:**
- Modify: `src/web/App.tsx`, `src/web/theme.ts`, `src/web/styles/global.css`
- Modify: `tests/e2e/home.spec.ts`
- Create: `docs/phase-6-interface.md`
- Create: `docs/design-system.md`
- Modify: `README.md`, `AGENTS.md`, `docs/lumabyte-plan.md`, `docs/project-structure.md`, `docs/testing.md`
- Create: `docs/screenshots/phase-6/` representative screenshots

**Interfaces:**
- Consumes: completed UI, existing backend, Playwright, local fonts, and explicit physical-test authorization.
- Produces: responsive accessible interface, simulated-fixture E2E states labeled in UI, reviewable screenshots, current phase documentation, and the app available at `http://localhost:4780`.

- [x] Add E2E coverage for device/group/selection/all controls, management dialogs, failures, mixed/offline/pending states, local fonts, and 1440×900, 1024×768, and 390×844 viewports.
- [x] Run focused Playwright tests and confirm the placeholder implementation fails the new acceptance checks.
- [x] Complete semantic status labels, keyboard/focus behavior, reduced motion, responsive rules, and screenshot capture; inspect each screenshot visually.
- [x] Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e`; all completed successfully.
- [x] Start production on loopback port 4780 and verify authorized physical lamp controls through the interface. Restoration was attempted, but full state equality was not confirmed; physical read/event evidence is separate from simulation and no visual observation is claimed.
- [x] Update requested documents, record the restoration limitation and screenshot paths, and prepare the documentation commit.

## Coverage Self-Review

The tasks cover the user requirements for API polling and stale snapshots, visual system and bulb states, individual and collective control, management, responsive accessibility, command outcomes, simulations, production/E2E/physical validation, screenshots, and all requested documentation. Backend changes are limited to a demonstrated gap required by an existing contract; otherwise the API remains unchanged.
