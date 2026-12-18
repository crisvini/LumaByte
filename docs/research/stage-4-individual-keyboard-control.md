# Stage 4 — Individual keyboard control

## Follow-up preflight — 2026-12-17

The physical keyboard again connected through the existing manager in a read-only preflight. No lighting reports were sent. The development store had no registered lamps or keyboards. The real execution adapter and identity binding are still absent, so this preflight does not establish application discovery, registration, or control. Physical Stage 4 and Stage 5 validation remains incomplete.

The coordinator now rejects an inconsistent keyboard result that claims acknowledgement without seven complete report acknowledgements. This is a fixture-tested result validation improvement, not evidence of physical acknowledgements.

## Validation status — 2026-12-17

Stage 4 remains incomplete. The owner authorized an individual keyboard browser test with the qualified temporary `#FE0000` frame. A read-only preflight opened the real Mancer Ghoul MK2 through `PeripheralManager` and the Windows HID transport, with zero Output reports. In a separate isolated application composition using the real Fastify server, real `DeviceRuntime`, existing coordinator, and Chromium, the interface displayed no keyboard candidates even while the independently started manager was connected. The isolated development data contained no device registrations; production data and the production service were not used.

The integration is incomplete: the normal server constructs `MixedCommandCoordinator` with the lamp runtime alone, and the repository contains no concrete `PeripheralExecutionPort` adapter connecting that coordinator to `PeripheralManager`. The coordinator requires a generation-bound candidate and a private keyed identity fingerprint, but the existing manager and HID transport do not expose a candidate fingerprint to that port. The browser cannot register the connected keyboard or submit an individual keyboard command through the existing application path. An invented candidate or fingerprint would only simulate that missing link and would not establish correct physical registration.

No HID lighting report or lamp lighting command was sent during this Stage 4 and 5 validation attempt. Individual Apply, correlated acknowledgements through the browser, and physical color, restoration, and typing observations therefore remain unverified for Stage 4. No owner visual observation is claimed. Stage 2 remains closed only under its restricted scope; Test D remains `WAIVED_BY_OWNER`.

## Automated evidence

- Focused Vitest coverage: 6 files, 107 tests passed, including keyboard and mixed-group components, manager, transport, coordinator, and mixed-state fixtures.
- Backend API fixture coverage: 17 tests passed, including peripheral registration, candidate expiration, mixed operations, unsupported keyboard colors, and independent outcomes.
- Chromium: 7 focused browser tests passed using simulated API fixtures. They cover discovery and registration presentation, preview without command submission, HEX/RGB synchronization, unsupported colors, explicit Apply, saved colors, responsive controls, keyboard accessibility, Light Mode, and the simulated mixed group.
- Strict typecheck and lint passed. The web and server builds passed; Vite retained its existing large-chunk advisory.

Fixture outcomes do not validate real-device registration, physical output, effect preservation, or visual appearance. The missing real adapter and its identity binding must be resolved before the requested end-to-end physical validation can be performed.

## Integrated development application follow-up — 2026-12-17

The development backend now connects the real keyboard manager to the coordinator with a DPAPI-protected keyed identity and rechecks the identity before each reopened frame. A read-only native preflight found the keyboard and produced a consistent keyed identity without Output reports. In a later real browser run, both lamps were online with readable state and the keyboard was discovered and registered through the application. One explicit individual temporary `#FE0000` request returned the normalized status `failed`. The then-current public result did not preserve enough detail to determine whether any report reached the keyboard; delivery is therefore treated as uncertain, and the frame was not retried. No owner visual observation was reported. Individual physical RGB validation remains incomplete.

The coordinator now distinguishes an explicitly uncertain manager result with a fixed, sanitized message. That correction cannot recover the missing detail from the completed physical attempt. Continuous RGB remains disabled, and the Session 0 and ongoing RGB release gates remain open.

A subsequent read-only check reopened the same keyed keyboard through the helper inside the existing one-second preparation budget (399 ms in that run). It sent no HID lighting reports and cannot establish the outcome of the earlier failed frame.
