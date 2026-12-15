# Phase 5 — Collective Lighting Control

## Intent

Let the local API apply existing lighting commands to an individual device, permanent group, temporary device selection, or all registered devices. Keep one `commandId` for each request while reporting each member independently. Supply typed aggregate state so a later interface can show uniform, mixed, unknown, unavailable, and mode-inapplicable values without discarding device state.

## Goals

- Resolve and validate the four planned target types and deduplicate device IDs before dispatch.
- Fan out through the existing `DeviceRuntime` and each lamp's existing ordered queue and connection.
- Preserve command order and coalescing per device; run different devices concurrently.
- Record per-device requested, pending, confirmed, failed, unavailable, unsupported, and superseded outcomes under one aggregate result.
- Apply saved lighting presets and lighting favorites explicitly, preserving their complete white or RGB state.
- Reuse existing group, preset, favorite-device, persistence, capability, and reconciliation contracts.
- Provide a typed pure function for aggregate state over any device subset while retaining the original device records in `/api/v1/state`.

## Non-goals and constraints

- No Phase 6 interface, animated scenes, effects, music, automations, or synchronization guarantee.
- No new device connections, LAN/HTTP exposure, credentials, dependency, or background replay.
- Startup and reconnect remain read-only. Collective work is issued only by an explicit API request.
- Production HTTP remains bound to `127.0.0.1`; the device adapter remains on the authorized LAN.
- Unavailable members do not block other devices, and successful members are not rolled back after a peer failure.
- Physical confirmation means a matching device event/readback. This does not claim visual confirmation.

## Approaches

1. **Add a separate collective orchestrator and queues.** Rejected because it would duplicate queueing, ordering, reconciliation, and connection ownership.
2. **Create one synthetic group device and route through a new adapter.** Rejected because it obscures per-device failures and does not preserve each lamp's existing queue.
3. **Resolve targets in the API and submit each member to `DeviceRuntime`.** Selected. `DeviceRuntime` keeps one aggregate result per command ID and updates the addressed member as each existing per-device queue progresses. This preserves individual command compatibility and allows concurrent fan-out without new connections.

## Contracts and behavior

- Request targets are `{ type: 'device', deviceId }`, `{ type: 'group', groupId }`, `{ type: 'selection', deviceIds }`, and `{ type: 'all' }`. Selection is temporary and is never persisted. Duplicate selection IDs are accepted and resolved once; malformed, empty, or unregistered selection members are rejected.
- A group must exist and resolve to at least one registered member. Group CRUD only changes metadata and persistence; it never changes lamp state. A device may belong to multiple groups.
- The existing power, color, brightness, mode, and temperature actions remain valid. `{ type: 'preset', presetId }` applies either a `preset` or lighting `favorite` record; device favorites remain the separate preferences list.
- A resolved preset becomes one typed internal state command per member, using the same queue and one write/read reconciliation cycle. Color presets preserve RGB and native brightness; white presets preserve brightness and relative temperature.
- A collective acceptance returns `202` with one aggregate `commandId`, the original normalized target, and one result per unique member. A full queue marks that member `failed` while other members continue. Individual-device queue saturation retains the existing `503` behavior.
- Aggregate status is the common member status when all members agree; it is `requested` when all are requested, `pending` while any member remains active, and `partial` when all are terminal with different outcomes. History eviction removes only fully terminal aggregate results.
- Aggregate power distinguishes `all-on`, `all-off`, `mixed`, `unknown`, and `unavailable`. Other attributes use `uniform`, `mixed`, `unknown`, `unavailable`, or `not-applicable`. Color, brightness, and temperature are compared only when all relevant known devices use a compatible mode. No aggregate invents an average.
- The public state continues to include every normalized device and group membership. The shared aggregate function accepts any subset, including temporary selections, so Phase 6 can calculate a view without creating persistent groups.

## Implementation choices left to the builder

- Keep target resolution, public projection, and API errors in the existing API modules.
- Keep aggregate state in `src/shared` as a pure function with explicit discriminated result types.
- Use the existing Vitest and Node test suites; physical validation runs only after automated checks and preserves the initial state when readable.
