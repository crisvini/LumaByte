# Phase 4 Individual Lighting Control Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add individually addressed lighting commands with serialized execution and read/event-confirmed state.

**Architecture:** Extend the existing shared contracts, Fastify API, and `DeviceRuntime`; keep a bounded command result cache and one rate-limited queue per existing device client. Normalize partial reports by merging only DPs 20–24 and derive public state revisions from persisted metadata plus volatile runtime changes.

**Tech Stack:** Node.js 24.24.0, npm 11.21.3, strict TypeScript, Fastify 5, Vitest/Node tests, `@open-tuya/local` 0.2.2, PowerShell.

**Spec:** `docs/superpowers/specs/2026-12-15-phase-4-individual-control-design.md`; product requirements are in `docs/lumabyte-plan.md` and `docs/phase-3-local-backend.md`.

## Global Constraints

- Production HTTP binds only to `127.0.0.1`; discovery and lamp traffic stay on the authorized Ethernet interface.
- Reuse the client held by `DeviceRuntime`; never create a second connection for commands.
- Only DPs 20–24 may be written; HSV remains private to the protocol adapter.
- Startup and reconnect read state only; they never replay earlier commands.
- ACK is not physical confirmation; reconcile by read or matching event and read before retrying a timeout.
- Device IDs, keys, private IPs, raw payloads, and driver errors do not enter API responses, logs, docs, or Git.
- No group/preset execution, final UI, Phase 5/6 work, internet-disconnection test, device reset/unlink, or firewall change.

## Review Focus

- Partial events omitting DP20 or the active mode's fields preserve prior known values; test in Task 2.
- Late reads from a replaced connection cannot overwrite current state; test in Task 2.
- Rapid alternating color and brightness input still sends the final valid DP24 value without concurrent writes; test in Task 3.
- A timed-out write that already reached the lamp is confirmed by reread without duplicate write; test in Task 3.
- An offline device receives no queued write after it reconnects; test in Task 3.

---

### Task 1: Public lighting commands and color math

**Files:**
- Modify: `src/shared/contracts.ts`, `src/shared/capabilities.ts`, `src/server/state-schema.ts`, `src/server/api-validation.ts`
- Modify: `src/server/state-adapter.ts`
- Create: `tests/unit/color.test.ts`, `tests/unit/command-validation.test.ts`
- Modify: `tests/unit/shared-contracts.test.ts`

**Interfaces:**
- Produces `LightingCommand` discriminants `power`, `color`, `brightness`, `mode`, and `temperature`.
- Produces `parseLightingCommand(value): LightingCommand | undefined` and RGB/HEX/HSV conversion helpers in the existing state adapter.
- Color state contains normalized full-value RGB plus independent native brightness; white state retains DP22 brightness and relative DP23 temperature.

- [x] Write Vitest cases for valid/invalid command discriminants, exact key/range checks, RGB↔HSV, HEX↔RGB, brightness mapping endpoints/rounding, and independent color brightness.
- [x] Run `npm run test:web` and confirm the new expectations fail for missing types/helpers and parser.
- [x] Implement the shared types, strict parser, profile capability shape, and pure color/brightness conversion functions.
- [x] Run `npm run test:web`, `npm run typecheck`, and `npm run lint`.
- [x] Commit as `feat: define individual lighting command contracts`.

### Task 2: Partial Data Point reconciliation and revisions

**Files:**
- Modify: `src/server/state-adapter.ts`, `src/server/device-runtime.ts`, `src/server/api.ts`
- Modify: `tests/state-adapter.test.ts`, `tests/device-runtime.test.ts`, `tests/api.test.ts`

**Interfaces:**
- `DeviceRuntime` merges allowlisted partial DP reports into per-connection known state and exposes a monotonically increasing volatile `stateRevision`.
- `GET /api/v1/state` revision is monotonic across both store changes and public runtime-state changes.

- [x] Write tests for partial white/color/power events, malformed updates retaining prior known values, old connection events ignored, availability recovery, and state revision advancing only on public state changes.
- [x] Run `npm run test:poc` and confirm the new partial/revision expectations fail.
- [x] Implement allowlisted DP merge, independent color brightness normalization, and combined snapshot revision without writing physical state to disk.
- [x] Run `npm run test:poc`, `npm run typecheck`, and `npm run lint`.
- [x] Commit as `fix: reconcile partial lamp state reports`.

### Task 3: Per-device command queue and physical reconciliation

**Files:**
- Modify: `src/server/device-runtime.ts`, `src/server/profiles.ts`
- Create: `src/server/command-queue.ts`
- Modify: `tests/device-runtime.test.ts`, `tests/profiles.test.ts`

**Interfaces:**
- `DeviceRuntime.submitCommand(commandId, deviceId, action): CommandResult` returns `requested` or a terminal initial result.
- `DeviceRuntime.commandResults()` returns recent bounded public results.
- One queue per device serializes the current `RuntimeClient`; command writes may contain only string keys `20` through `24`.

- [x] Write tests for each supported action's exact DP writes, two-device concurrency isolation, per-device order, 150 ms rate limit and replacement, final-value delivery, offline rejection/no replay, timeout read-before-retry, ACK-pending behavior, correlated confirmation, external reports, per-mode restoration, and no cross-connection callbacks.
- [x] Run `npm run test:poc` and confirm the new command expectations fail.
- [x] Implement queue/coalescing, mode memory, safe write projection, read/event confirmation, and timeout reconciliation on the existing client.
- [x] Run `npm run test:poc`, `npm run typecheck`, and `npm run lint`.
- [x] Commit as `feat: execute reconciled commands on device runtime`.

### Task 4: Command API and state results

**Files:**
- Modify: `src/server/api.ts`, `src/server/api-validation.ts`, `src/server/app.ts`
- Modify: `tests/api-validation.test.ts`, `tests/api.test.ts`, `tests/server-security.test.ts`

**Interfaces:**
- `POST /api/v1/commands` accepts `{ target: { type: 'device', deviceId }, action }` only and returns HTTP 202 with `{ commandId, result }`.
- `GET /api/v1/state` includes bounded updated command results.
- Validation, unknown device, unsupported capability, runtime failure, and command outcomes use stable public shapes without private detail.

- [x] Write API tests for each action, malformed/extra fields, group target rejection, missing device, offline/unsupported result shape, HTTP 202, state polling, local-origin guard, and redaction.
- [x] Run `npm run test:poc` and confirm the route and result expectations fail.
- [x] Implement the route and connect it to the runtime service without changing production bind/security settings.
- [x] Run `npm run test:poc`, `npm run typecheck`, and `npm run lint`.
- [x] Commit as `feat: add individual lighting commands API`.

### Task 5: Documentation, full verification, and production API session

**Files:**
- Modify: `AGENTS.md`, `README.md`, `docs/lumabyte-plan.md`, `docs/phase-3-local-backend.md`, `docs/project-structure.md`, `docs/testing.md`
- Create: `docs/phase-4-individual-control.md`
- Test: all automated suites and the production API build.

- [x] Update docs with the exact command schema, DPs, reconciliation states, boundaries, and separate simulated/physical evidence.
- [x] Run `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, and `npm run test:e2e` with process-local portable Node PATH.
- [x] Start the real production build on loopback; verify discovery, both device states, commands through HTTP, polling, restart read-only behavior, and restoration of each initial state. Do not print identity or state-record data. Discovery returned one candidate per scan despite two registered/online devices; record the discrepancy.
- [x] Check `git diff --check`, source/docs/build output for forbidden private material, and final branch/status. No private device IDs or machine-specific records were found; matches were static documentation/code strings, integrity hashes, and synthetic fixtures.
- [x] Commit documentation and verification updates on the feature branch.
- [ ] Push `phase-4-individual-control` to GitHub without merging it.

