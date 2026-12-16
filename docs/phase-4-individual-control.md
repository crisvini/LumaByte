# Phase 4 — Individual Lighting Control

Phase 4 adds individual lamp commands to the Phase 3 backend. It reuses the existing CLI, lamp profiles, credential store, discovery path, and one `@open-tuya/local` client held by `DeviceRuntime` per registered lamp. HTTP remains on `127.0.0.1`; physical device traffic remains on the authorized LAN.

## API

`POST /api/v1/commands` accepts one registered device target:

```json
{
  "target": { "type": "device", "deviceId": "<public UUID>" },
  "action": { "type": "power", "value": true }
}
```

The server validates the exact discriminated action and fields. It returns HTTP 202 as `{ commandId, result }`, where `result` is a normalized `CommandResult` with the target, initial status, and per-device result. A result may be `requested`, `pending`, `confirmed`, `failed`, `unavailable`, `unsupported`, or `superseded`. HTTP acceptance and the Tuya write acknowledgement are not physical confirmation. `GET /api/v1/state` returns the bounded recent results; its revision advances when public runtime state, availability, last-seen time, or command results change.

Supported actions:

| Action | Public values | Device mapping |
| --- | --- | --- |
| `power` | `value: boolean` | DP20 |
| `color` | `color: { red, green, blue }`, each integer 0–255 | DP21=`colour`; DP24 HSV wire value |
| `brightness` | `percent`, integer 1–100 | DP22 in white mode; DP24 HSV value in color mode |
| `mode` | `value: "white"` or `"colour"` | DP21 and, when an in-memory confirmed setting exists, that mode's last confirmed values |
| `temperature` | `value`, integer 0–1000 | DP21=`white`; DP23 relative value |

The Phase 4 path writes only DPs 20–24. It does not support group targets or apply presets. Unknown devices return 404; invalid or extra request fields return 400. Offline registered devices return HTTP 202 with `unavailable`; runtime outcomes do not disclose driver errors, network addresses, private IDs, keys, or raw payloads.

## Color, brightness, and white light

RGB is the canonical public color representation. RGB conversion uses full-value channels and a separate native brightness value, so changing brightness cannot progressively reduce saturation or alter hue. Normalized white-state brightness is 10–1000; color-state brightness is 0–1000. Command inputs express brightness as a percentage. HEX conversion is available at the adapter boundary. HSV and its 12-character hexadecimal DP24 representation remain private to the protocol adapter.

Brightness commands are validated in the integer range 1–100 and mapped by multiplying by 10 into the lamp's native 10–1000 range. White mode brightness uses DP22. Color brightness changes HSV value while retaining the selected hue and saturation; color changes retain the current color-mode brightness. Brightness zero is not used as power-off; power is a separate DP20 action.

White mode uses native lamp control. DP22 sets brightness from 10 to 1000. DP23 sets relative temperature from 0 to 1000: 0 is the observed warm extreme and 1000 is the observed cool extreme. The API does not claim a Kelvin conversion. The last confirmed settings per mode remain in memory and are restored only on an explicitly requested mode change; they are not persisted as physical state.

## Queue and reconciliation

Each lamp has one ordered queue that uses its existing runtime client. Different lamps may run independently. A device admits at most 100 outstanding commands and retains at most 100 recent results; when no slot can be reclaimed, the API returns HTTP 503. Continuous color and brightness changes rate-limit intermediate sends to one per 150 ms, replace obsolete unsent values of the same property even at queue capacity, and deliver the final valid value. If a lamp is unavailable, queued work is dropped and is not replayed after reconnect.

A command progresses from requested to pending after dispatch and becomes confirmed only after a matching device event or readback. External Smart Life changes update normalized state. A timed-out write triggers a read before at most one retry. Failures preserve the last confirmed state. Partial DP events merge only reported allowlisted values into the known state; malformed partial updates and events from replaced connections are ignored. Volatile public state and command result changes advance the state revision without writing each physical update to disk.

Startup and reconnect only read state and never replay prior commands. Logging and API projections exclude raw DP payloads and driver error details.

## Verification record

Automated tests use synthetic devices and fake runtime clients; they verify the color math, public validation, supported DP mappings, serialization/coalescing, timeouts, reconciliation, external reports, unavailable handling, and response normalization. Production HTTP and physical lamp readbacks are listed separately below after the authorized Phase 4 device session.

### Automated

Using the portable Node.js 24.24.0 installation, `npm test` passed with 33 Vitest tests, 60 Node tests, the fictional-key credential-store test, and the Windows management checks. `npm run typecheck`, `npm run lint`, `npm run build`, and `npm run test:e2e` also passed; Playwright reported one passing Chromium smoke test. The production bundle still emits the existing chunk-size advisory (640.33 kB minified); optimization is Phase 7 work.

### Production API and physical devices

The production Fastify server ran on loopback with two registered devices. Both were online and had known normalized state. The production discovery route returned one candidate on each of two scans, while both registered lamps remained online. This candidate-count discrepancy is unresolved; the accepted discovery code only returns announcements received and matched during each scan.

After the reconciliation fixes, the production API retest confirmed 24 individual commands across both lamps (12 per lamp): power ON/OFF, white/color mode, RGB primaries, color and white brightness, and relative temperature at both endpoints. The final `GET /api/v1/state` result for each restoration command was confirmed. Percent brightness maps to native steps of 10, so a starting native brightness between those steps can only be restored to the nearest public percentage value. Earlier production checks confirmed that startup/restart reads state without replaying commands and that group targets receive HTTP 400.

No visual claim is made from this session: the physical evidence is the device event/readback exposed through the production API. Existing visual and physical capability evidence remains in the Phase 1 report. Temporary-unavailability and external-report behavior were verified with simulated runtime clients; no physical disconnection was induced.

## Phase 5 extension

Phase 4 was reviewed and approved, then fast-forwarded from `phase-4-individual-control` into `main`. Phase 5 preserves this individual command path and extends it to groups, temporary selections, all registered devices, aggregate state, per-member results, and explicit lighting preset/favorite application. See [Phase 5 collective control](phase-5-collective-control.md) for its contracts and separate verification evidence.
