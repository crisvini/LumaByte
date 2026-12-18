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

## Deadline correction and physical browser validation — 2026-12-18

The earlier generic failure could not be reconstructed from its saved public result. Code inspection found a deadline defect consistent with that failure: the one-second frame timer started when the UI request was accepted and included helper shutdown/restart, discovery, keyed identity verification, and opening the collection. That left an unpredictable portion of the frame budget for its seven reports. The same deadline also included helper cleanup after the frame had already received all acknowledgements.

Preparation now has its own bounded one-second budget. The one-second frame deadline starts only after the freshly discovered identity has been checked and the collection opened. Helper cleanup has a separate bounded deadline. Manager results retain a sanitized stage, submitted-report count, acknowledged-report count, and delivery classification; the coordinator turns failures into fixed public messages without transport errors, identities, paths, or credentials. The real manager/adapter/coordinator test uses `WindowsHidTransport` with a fixture helper delayed 850 ms during identity preparation and confirms seven ordered acknowledgements. A manager regression reproduces the old timeout after two acknowledgements and verifies the corrected frame completes after slow preparation.

The existing registered keyboard was controlled once through the real development browser with `#FE0000`. The API and rendered keyboard controls reported `acknowledged`; the manager only returns that result after all seven correlated report acknowledgements validate. The UI separately displayed `Physically observed RGB: Current color unknown`. No owner visual observation is reported. The Stage 4 browser smoke test therefore passed for the qualified temporary action and the acknowledgement/observation distinction. The earlier uncertain operation was not replayed. Continuous RGB and the Session 0 release gate remain open.

## Stage 7 production integration addendum — 2026-12-18

The production application now composes the identity-bound adapter and the packaged x64 Windows HID helper in the installed Password/AtLogon Session 0 task. The production Peripherals page distinguishes subsystem and discovery states, then discovers and registers the actual revision `0103` keyboard. A registered device is shown as connected and is removed from the discovered list. Production identity material remains protected by DPAPI CurrentUser outside the repository.

The real production browser applied `#FFFFFF` explicitly. The backend returned two complete frames and 14/14 correlated report acknowledgements; the UI continued to describe physical color observation as unknown. The owner saw white, then the original blue `Corrugated` effect return, and confirmed normal typing. The same check passed through the actual task, backend, and packaged helper rather than an isolated development process. Startup and reconnect remain read-only.

Production composition initially failed to forward progress, operation identity, and cancellation from the API coordinator into `PeripheralManager`. `createKeyboardExecutionBinding` now preserves those arguments. A regression exercises the production binding through `MixedCommandCoordinator`, and the real production Cancel control stopped after one complete 7/7 frame with no later report. See the [Stage 7 release record](stage-7-release-validation.md) for the separate physical cancellation observation and restart evidence.
