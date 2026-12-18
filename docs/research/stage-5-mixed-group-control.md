# Stage 5 — Mixed Group Control

**Review status:** implemented; a real mixed RGB operation produced independent partial outcomes. The all-member physical result remains incomplete because one registered lamp was unavailable. Stage 5 shared-color release and continuous-RGB completion remain gated by the Stage 2 physical evidence.

## Combined Stage 4 and 5 validation attempt — 2026-12-17

The owner authorized one temporary mixed-group `#FE0000` operation and one lamp-only CCT operation. Neither operation was sent. Read-only physical preflight connected the Ghoul MK2 through the real manager and transport with zero HID Output reports. A separate real Fastify and Chromium composition using isolated development data showed zero keyboard candidates because no concrete `PeripheralExecutionPort` connects `PeripheralManager` to the coordinator or supplies its required private keyed candidate identity. The normal server also constructs the coordinator without a keyboard port. A temporary group containing a registered physical keyboard could therefore not be created through the existing application path.

The focused fixture checks passed: 107 Vitest tests across six files, 17 backend API tests, and seven Chromium browser tests; typecheck and lint passed. The browser tests used simulated API responses and do not establish lamp state, HID acknowledgements, or owner visual evidence. No physical lamp or keyboard lighting operation was sent in this validation attempt, so mixed RGB, lamp-only CCT, effect preservation, and their physical outcomes remain unverified. The Stage 5 temporary validation and ongoing RGB release gate both remain open. See the [Stage 4 record](stage-4-individual-keyboard-control.md) for the integration finding.

## Implemented scope

- Groups keep their ordered `{ type: 'lamp' | 'keyboard', id }` membership. The editor adds, removes, and reorders either device type, shows type and connection status, and submits the full member list. Existing lamp-only groups remain readable. Name-only edits preserve the current members, and a legacy `deviceIds` update is rejected for a mixed group rather than silently dropping keyboards.
- Mixed group color and RGB preset requests use one public command ID and one coordinator operation. Lamp writes continue through the existing `DeviceRuntime` clients and ordered queues. Keyboard frames continue through `PeripheralManager`. Each accepted member keeps an independent outcome, requested color, safe reason, and physical observation field; terminal lamp results are retained in the coordinator's bounded operation history even if the original lamp command row is evicted.
- RGB presets persist only a name and color. Existing full-state lighting presets and favorites retain their previous lamp behavior. Group RGB controls do not expose or call effect selection.
- Mixed RGB aggregation reports `Uniform`, `Mixed`, `Unknown`, `Unavailable`, or `Not applicable` from applicable members' online state and observed RGB values. Keyboard protocol acknowledgements do not supply an observed color.
- The group view and responsive controls identify lamps and keyboards separately. Per-member rows show connection, requested color, operation state, and the applicable result or safe reason. The UI labels every mixed-group RGB request as a temporary whole-board keyboard override and explains that lamps keep native color behavior.

## Current keyboard limitation

The capability profile permits only `#FE0000` for the single temporary whole-board RGB frame. The implementation does not clamp or replace other requested colors; it reports those keyboard members as `unsupported` while compatible lamp members still receive the exact requested color. The group and public API paths still send one frame per explicit request and do not select an effect. An internal bounded continuous sender now exists in `PeripheralManager`, but it has no approved duration, frame-count limit, or cadence in production and is not exposed or enabled by the capability profile. It rejects requests without explicit validated configuration. The supported visible duration remains unestablished.

`acknowledged` means protocol acknowledgement only. It is distinct from lamp confirmation and from a keyboard color observation. The current keyboard API has no color readback, so its physical observation remains `unknown` after acknowledgement. The earlier physical validation recorded in [Ghoul MK2 RGB validation](ghoul-mk2-rgb-validation.md) is not evidence from this Stage 5 implementation review.

## Architecture

The flow remains React → Fastify API → Mixed Command Coordinator. The coordinator dispatches Tuya lamp members through the existing `DeviceRuntime` and USB HID keyboard members through the existing `PeripheralManager`. It does not add a queue, duplicate Tuya clients, poll for terminal results, or move execution responsibilities between runtimes. The optional `DeviceRuntime` result notification remains read-only.

Group-level mixed RGB actions are limited by the coordinator to color and RGB-preset operations. Existing lamp-only commands, full-state presets, queue ordering, rate limits, coalescing, reconciliation, and bounded command history remain on their existing paths.

## Automated evidence

The Stage 5 tests use synthetic registrations, simulated API responses, and fixture transports only. They cover typed group creation and editing, order preservation, member removal, legacy updates, mixed RGB dispatch, a single operation ID, requested colors, independent and partial outcomes, unsupported keyboard colors, RGB-only presets, lamp-only full-state presets, keyboard acknowledgement without observation, mixed-state transitions, accepted membership during later edits, supersession, runtime history eviction, and responsive desktop/tablet/mobile UI.

These tests do not send HID reports to a physical keyboard or commands to physical lamps. Browser screenshots from Stage 5 are test artifacts generated from simulated data, not physical observations.

## Physical validation and completion gate

No physical test was performed for this Stage 5 work or the bounded continuous sender. Stage 5 remains implemented but incomplete until Stage 2 physically demonstrates continuous visible RGB for an owner-agreed maximum duration and frame-count limit, the explicitly configured cadence, duration expiry, cancellation, disconnect, shutdown, natural effect restoration, and normal typing afterward. The Stage 1 production Session 0 access gate and separate owner authorization for physical tests also remain applicable.

Until those gates pass, mixed group RGB remains explicitly temporary and must not be presented as continuous control. Stage 5 completion and its commit remain pending; the bounded sender extension does not change group behavior or close this gate. No physical lighting write or real HID report was made.

## Integrated development application follow-up — 2026-12-17

In the real application run described in the Stage 4 record, keyboard registration succeeded and two lamps provided readable state. The individual temporary keyboard RGB operation returned a generic failure with delivery undetermined. To avoid retrying a potentially uncertain frame, no mixed keyboard RGB command was sent. A separate lamp-only CCT request was sent through the development application API and both lamp members reached `confirmed` through the existing lamp runtime. No owner visual observation was reported. Mixed physical RGB validation and the Stage 5 shared-color release gate remain open.

## Deadline correction and physical browser validation — 2026-12-18

After the deadline fix described in the [Stage 4 record](stage-4-individual-keyboard-control.md), the real browser created a development-only group containing both registered lamps and the registered keyboard, then submitted one shared `#FE0000` operation. The normalized result was `partial`: one lamp was `confirmed` through the existing lamp runtime, the other lamp was `unavailable` (`device_disconnected` during read-only preflight), and the keyboard was `acknowledged` after all seven correlated reports. The browser showed the three independent member outcomes and reported the keyboard color as unobserved. No command was sent to the offline lamp, no CCT request was repeated, and no owner visual observation is claimed.

This validates the mixed dispatch and partial-result path against the real application and hardware that was available. It does not validate a successful physical response from both lamps or a keyboard color observation. The all-member Stage 5 physical criterion remains incomplete until the second registered lamp is available for an explicitly requested mixed operation. The successful lamp-only CCT evidence recorded above is preserved. Continuous RGB and Session 0 release gates remain open.
