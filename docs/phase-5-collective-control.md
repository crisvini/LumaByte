# Phase 5 — Collective Lighting Control

Phase 5 extends the Phase 4 command route to individual devices, permanent groups, request-local selections, and all registered devices. It reuses the persisted group/preset contracts and the existing `DeviceRuntime` client and per-device queue. HTTP remains on `127.0.0.1`; lighting traffic remains on the authorized local network. This phase adds no interface.

## Targets and actions

`POST /api/v1/commands` accepts one target and one action:

```json
{
  "target": { "type": "group", "groupId": "<public UUID>" },
  "action": { "type": "power", "value": true }
}
```

Targets are `device` with `deviceId`, `group` with `groupId`, `selection` with `deviceIds`, or `all`. Duplicate IDs and overlapping group members resolve once per registered device. An empty or invalid selection/group and missing references are rejected; an empty all-devices set is rejected. Individual device requests retain the Phase 4 response behavior.

Supported actions are power on/off, RGB color, brightness percentage, white/color mode, relative white temperature, and explicit preset/favorite application by stored preset ID. Presets retain their complete white or RGB lighting state, including power, mode, native brightness, RGB values or relative temperature. Device capability ranges are checked for each member. Unsupported members receive their own result. Kelvin conversion is not inferred.

## Groups and selections

Group create, edit, delete, and membership operations persist metadata and validate registered device references. Membership may overlap. These operations do not send lighting commands. A temporary selection exists only in the command request and is never persisted as a group. Selecting a group likewise does not change its members' lighting.

## Per-device execution and results

The server creates one `commandId` for a collective request, then submits each unique member through its existing runtime client and ordered queue. Different devices can execute concurrently; individual and collective commands for the same device retain queue order. Continuous color and brightness changes keep the existing 150 ms rate limit and obsolete-value coalescing. No new device connections are opened.

Each result contains the original target and one independent member result per resolved device. Member states distinguish `requested`, `pending`, `confirmed`, `failed`, `unavailable`, `unsupported`, and `superseded`. The aggregate status stays common while member statuses agree and becomes `partial` for differing terminal outcomes. An offline or unsupported member does not block other members. Queue-capacity failures are recorded against that member; successful lamps are not rolled back. Commands are discarded when unavailable and are never replayed after reconnect.

The bounded history evicts only terminal results, never a command with a member still in progress. Result changes advance the snapshot revision. HTTP acceptance and a device ACK are not confirmation; a matching device event or readback confirms the member. A timeout is reconciled through a state read before any permitted retry.

## Mixed state for later clients

`aggregateLightingState(devices)` in `src/shared/aggregate-state.ts` accepts any set of normalized devices. It returns a typed value for each attribute and retains the individual device records separately. Power reports `all-on`, `all-off`, `mixed`, `unknown`, or `unavailable`. Mode, RGB, brightness, and relative temperature report `uniform`, `mixed`, `unknown`, `unavailable`, or `not-applicable`. RGB and brightness are compared only when all known devices share color mode; temperature is compared only in uniform white mode. Different modes are not treated as comparable, and the function does not invent averages. `/api/v1/state` continues to expose each device's normalized state and availability for a later interface to aggregate.

## Verification evidence

Automated tests use synthetic state and fake clients. They cover target resolution and deduplication, overlapping groups, request-local selections, group reference integrity, attribute aggregation, unknown/offline members, parallel dispatch, same-device ordering, queue limits, active history retention, partial outcomes, favorite/preset application, and preservation of individual command behavior.

The production API session began with two online devices in known, different lighting modes. Both confirmed collective power on/off, color mode, the same RGB value, brightness through a temporary selection, white mode, relative temperature, and a stored lighting favorite through a temporary group. An individual power change produced mixed-power state in the next normalized read; the following collective command confirmed both on. Per-device preset applications restored the original states, which matched the initial API readback. Temporary group and preset records were removed. These are read/event confirmations through the production API; no visual observation was made and no lamp was disconnected.

At the Phase 5 sign-off, discovery returning one candidate, the bundle-size advisory, and the definitive scheduled-task installation were deferred to Phase 7. Phase 7 later confirmed both discovery candidates, reduced the initial bundle, and installed the Password/AtLogon task. The production task's move from the Phase 7 worktree to the permanent `main` checkout is documented in [Phase 7 stabilization](phase-7-stabilization.md). The task status check recorded here was uninstalled; the production server was started only for the physical API session and stopped afterward.
