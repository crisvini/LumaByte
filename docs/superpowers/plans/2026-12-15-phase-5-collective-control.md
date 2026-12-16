# Phase 5 Collective Lighting Control Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add validated collective targets, per-device results, lighting preset application, and typed mixed-state calculation while preserving the individual command path.

**Architecture:** Resolve targets from the current persisted snapshot in the existing API. Submit unique members to the existing `DeviceRuntime`; retain one result per request and update each member from its existing ordered queue. Add a pure shared aggregate-state function for any selected `Device[]`.

**Tech Stack:** Strict TypeScript, Fastify, Node.js 24, Vitest, Node test runner, PowerShell, npm.

**Spec:** `docs/superpowers/specs/2026-12-15-phase-5-collective-control-design.md`

## Global Constraints

- Keep production HTTP bound to `127.0.0.1`; discovery and device communication stay on the authorized Ethernet interface.
- Do not add CORS, authentication, HTTPS, firewall rules, LAN exposure, dependencies, or extra device connections.
- Startup and reconnect may read state only. Never replay commands or write lighting Data Points during startup/reconnect.
- Keep Local Keys, credential blobs, private identities, IPs, raw payloads, and machine-specific records outside Git, API responses, and logs.
- Preserve the CLI, profiles, Data Point mappings, DPAPI CurrentUser store, and individual command behavior.
- No interface implementation, Phase 6 work, animated scenes, effects, music, automations, or internet-disconnection test.
- Preserve per-device queue ordering, 150 ms continuous adjustment behavior, superseding, reconciliation, and bounded history without evicting active work.
- English code, interface text, commits, and technical documentation; use portable Node.js 24 without changing global PATH.

## Review Focus

- Duplicate or overlapping selections must produce exactly one result and queue entry per registered device. Test in Task 2 with duplicate IDs and overlapping group membership.
- A request mixing an offline lamp and an online lamp must dispatch to the online lamp and preserve both outcomes. Test in Task 3 with one shared command ID.
- Full per-device queues and full aggregate history must not lose accepted member results or evict active results. Test in Task 3 with queue-capacity and active-history cases.
- Color, brightness, and temperature from incompatible modes must not appear as comparable uniform values. Test in Task 1 with mixed white/color states.
- A stored favorite lighting state must remain distinct from the device favorites list and preserve every mode-specific value. Test in Task 4 through API application of a `favorite` preset.

---

### Task 1: Typed aggregate lighting state

**Files:**
- Create: `src/shared/aggregate-state.ts`
- Modify: `src/shared/contracts.ts`
- Test: `tests/unit/aggregate-state.test.ts`

**Interfaces:**
- Produces: `aggregateLightingState(devices: readonly Device[]): AggregateLightingState`.
- Each attribute is a discriminated result. Power uses `all-on`, `all-off`, `mixed`, `unknown`, or `unavailable`. Mode, color, brightness, and temperature use `uniform`, `mixed`, `unknown`, `unavailable`, or `not-applicable`.
- A uniform result carries its typed value; other statuses carry no confirmed value.

- [x] **Step 1: Write failing tests** for empty input, all-on/all-off/mixed power, uniform and differing values, unknown and offline members, mixed modes, and mode-inapplicable values. Assert color comparison uses all three RGB channels and no numeric average is returned.
- [x] **Step 2: Run `npm run test:web -- --run tests/unit/aggregate-state.test.ts` and verify the new import/function is missing.**
- [x] **Step 3: Implement the aggregate contracts and pure function.** Treat any offline member as unavailable and any unknown/null state as unknown before claiming uniform or mixed state. Compare brightness/color only for a uniform color mode, and temperature only for a uniform white mode.
- [x] **Step 4: Run the focused test, then `npm run typecheck`.** Both must pass.
- [x] **Step 5: Commit** as `feat: add typed aggregate lighting state`.

### Task 2: Target validation and API resolution

**Files:**
- Modify: `src/shared/contracts.ts`
- Modify: `src/server/api-validation.ts`
- Modify: `src/server/api.ts`
- Modify: `tests/unit/command-validation.test.ts`
- Modify: `tests/api.test.ts`

**Interfaces:**
- Consumes: `CommandTarget` and `LightingCommand` from shared contracts.
- Produces: `LightingCommandRequest`, including `{ type: 'preset'; presetId: string }`, and `DeviceApiService.submitCollectiveCommand(commandId, target, deviceId, action)` for collective targets.
- The API resolves a target into unique `DeviceRegistration[]`; it returns 404 for missing devices/groups/presets, 400 for malformed/empty/unregistered selections or empty groups, and 202 with the normalized original target and per-member results.

- [x] **Step 1: Write failing parser and API tests** for all four target shapes, invalid references, empty selection/group, duplicate selections, group overlap, all devices, missing preset IDs, and preserved individual response shape.
- [x] **Step 2: Run the focused Vitest and Node tests** and verify each new behavior fails for the expected missing validation/resolution.
- [x] **Step 3: Implement exact-key request parsing, target resolution, duplicate removal, preset lookup, and allowlisted aggregate result normalization.** A selection remains request-local; no group or lighting change occurs during target resolution.
- [x] **Step 4: Run focused tests and `npm run typecheck`.**
- [x] **Step 5: Commit** as `feat: resolve collective lighting targets`.

### Task 3: Per-member runtime results and collective dispatch

**Files:**
- Modify: `src/server/device-runtime.ts`
- Modify: `src/server/api.ts`
- Modify: `tests/device-runtime.test.ts`
- Modify: `tests/api.test.ts`

**Interfaces:**
- Consumes: collective target resolution and `submitCollectiveCommand` API contract from Task 2.
- Produces: one `CommandResult` per collective `commandId`, with unique member statuses updated by `deviceId` through each existing `DeviceCommandQueue`.
- Aggregate status is terminal only when all members are terminal; mixed terminal outcomes produce `partial`.

- [x] **Step 1: Write failing runtime/API tests** for parallel dispatch to two clients, one shared ID, concurrent individual/collective ordering on the same lamp, offline partial success, per-member unsupported/full-queue outcomes, coalescing, revision changes, and retaining active results at history capacity.
- [x] **Step 2: Run the focused Node/Vitest tests and verify the expected failures.**
- [x] **Step 3: Implement aggregate result updates by member, concurrent fan-out through existing queues, individual queue failure recording for collective requests, and eviction of terminal aggregate history only.** Preserve the legacy individual `503` capacity behavior.
- [x] **Step 4: Run focused tests and the full `npm test` suite.**
- [x] **Step 5: Commit** as `feat: dispatch collective commands with member results`.

### Task 4: Preset/favorite application and group integrity

**Files:**
- Modify: `src/shared/contracts.ts`
- Modify: `src/server/api-validation.ts`
- Modify: `src/server/device-runtime.ts`
- Modify: `tests/api.test.ts`
- Modify: `tests/device-runtime.test.ts`
- Modify: `tests/unit/state-schema.test.ts`

**Interfaces:**
- Consumes: `LightingCommandRequest` preset lookup and collective dispatch from Tasks 2–3.
- Produces: an internal typed `apply-state` command carrying a validated `LightingState`; each member writes the complete compatible DP20–24 state once through its existing queue and reconciliation path.
- A lighting favorite is a `Preset` with category `favorite`; `Preferences.favoriteDeviceIds` remains device bookmarking.

- [x] **Step 1: Write failing tests** for white and RGB preset values, `favorite` category application, unsupported mode outcomes, overlapping persisted group membership, and group metadata CRUD producing no device command.
- [x] **Step 2: Run focused tests and verify the intended failures.**
- [x] **Step 3: Implement the internal full-state command and capability checks.** White state preserves power, brightness, and relative temperature; color state preserves power, RGB, and native brightness.
- [x] **Step 4: Run focused tests, `npm run typecheck`, and `npm run lint`.**
- [x] **Step 5: Commit** as `feat: apply lighting presets to collective targets`.

### Task 5: Documentation and full validation

**Files:**
- Create: `docs/phase-5-collective-control.md`
- Modify: `AGENTS.md`
- Modify: `README.md`
- Modify: `docs/lumabyte-plan.md`
- Modify: `docs/phase-4-individual-control.md`
- Modify: `docs/testing.md`
- Modify: `docs/project-structure.md`

- [x] **Step 1: Document** target/action contracts, result aggregation, mixed state, queue behavior, preset application, and separate simulated/physical evidence. Phase 4 was approved/integrated. Phase 5 was subsequently approved and integrated into `main`; discovery, bundle, and scheduled-task follow-ups remain Phase 7 work.
- [x] **Step 2: Run** `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e` with portable Node.js 24; read each result.
- [x] **Step 3: Validate the production API physical session** on both registered lamps: record initial public states; apply collective power, RGB, brightness, white mode, temperature, and a favorite/preset; observe a deliberate individual/collective difference; restore each initial state when possible. Poll `/api/v1/state` for terminal results and identify read/event evidence separately from visual evidence. Do not induce a disconnect.
- [x] **Step 4: Update the documentation evidence with actual results, or identify unavailable production prerequisites without inventing evidence.**
- [x] **Step 5: Commit** as `docs: document Phase 5 collective lighting control` (`4dab10c`).
- [x] **Step 6: Push `main` with the approved Phase 4 fast-forward and push `phase-5-collective-control` without merging it.**

## Final checks

- [x] Verify the branch contains only Phase 5 plus the requested Phase 4 integration.
- [x] Verify `git status` is clean and no credential/device identity material is staged or committed.
- [x] Confirm the Phase 5 branch remains unmerged and report physical evidence separately from simulations.
