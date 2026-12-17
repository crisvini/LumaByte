# Stage 5 — Mixed Group Control

**Review status:** implementation is available for owner review. Stage 5 shared-color completion remains pending the Stage 2 continuous-RGB physical evidence gate. No completion commit has been created.

## Implemented scope

- Groups keep their ordered `{ type: 'lamp' | 'keyboard', id }` membership. The editor adds, removes, and reorders either device type, shows type and connection status, and submits the full member list. Existing lamp-only groups remain readable. Name-only edits preserve the current members, and a legacy `deviceIds` update is rejected for a mixed group rather than silently dropping keyboards.
- Mixed group color and RGB preset requests use one public command ID and one coordinator operation. Lamp writes continue through the existing `DeviceRuntime` clients and ordered queues. Keyboard frames continue through `PeripheralManager`. Each accepted member keeps an independent outcome, requested color, safe reason, and physical observation field; terminal lamp results are retained in the coordinator's bounded operation history even if the original lamp command row is evicted.
- RGB presets persist only a name and color. Existing full-state lighting presets and favorites retain their previous lamp behavior. Group RGB controls do not expose or call effect selection.
- Mixed RGB aggregation reports `Uniform`, `Mixed`, `Unknown`, `Unavailable`, or `Not applicable` from applicable members' online state and observed RGB values. Keyboard protocol acknowledgements do not supply an observed color.
- The group view and responsive controls identify lamps and keyboards separately. Per-member rows show connection, requested color, operation state, and the applicable result or safe reason. The UI labels every mixed-group RGB request as a temporary whole-board keyboard override and explains that lamps keep native color behavior.

## Current keyboard limitation

The capability profile permits only `#FE0000` for the single temporary whole-board RGB frame. The implementation does not clamp or replace other requested colors; it reports those keyboard members as `unsupported` while compatible lamp members still receive the exact requested color. The keyboard path sends one frame per explicit request, has no continuous sender or automatic frame retry, and does not select an effect. The supported visible duration is not established.

`acknowledged` means protocol acknowledgement only. It is distinct from lamp confirmation and from a keyboard color observation. The current keyboard API has no color readback, so its physical observation remains `unknown` after acknowledgement. The earlier physical validation recorded in [Ghoul MK2 RGB validation](ghoul-mk2-rgb-validation.md) is not evidence from this Stage 5 implementation review.

## Architecture

The flow remains React → Fastify API → Mixed Command Coordinator. The coordinator dispatches Tuya lamp members through the existing `DeviceRuntime` and USB HID keyboard members through the existing `PeripheralManager`. It does not add a queue, duplicate Tuya clients, poll for terminal results, or move execution responsibilities between runtimes. The optional `DeviceRuntime` result notification remains read-only.

Group-level mixed RGB actions are limited by the coordinator to color and RGB-preset operations. Existing lamp-only commands, full-state presets, queue ordering, rate limits, coalescing, reconciliation, and bounded command history remain on their existing paths.

## Automated evidence

The Stage 5 tests use synthetic registrations, simulated API responses, and fixture transports only. They cover typed group creation and editing, order preservation, member removal, legacy updates, mixed RGB dispatch, a single operation ID, requested colors, independent and partial outcomes, unsupported keyboard colors, RGB-only presets, lamp-only full-state presets, keyboard acknowledgement without observation, mixed-state transitions, accepted membership during later edits, supersession, runtime history eviction, and responsive desktop/tablet/mobile UI.

These tests do not send HID reports to a physical keyboard or commands to physical lamps. Browser screenshots from Stage 5 are test artifacts generated from simulated data, not physical observations.

## Physical validation and completion gate

No physical test was performed for this Stage 5 work. The shared-color completion gate remains open until Stage 2 physically demonstrates continuous visible RGB for an owner-approved duration, duration expiry, cancellation, and safe effect restoration after normal completion, cancellation, disconnect, and shutdown. The Stage 1 production Session 0 access gate and separate owner authorization for physical tests also remain applicable.

Until those gates pass, mixed group RGB remains explicitly temporary and must not be presented as continuous control. Stage 5 completion and its commit remain pending; no commit, push, merge, physical lighting write, or real HID report was made for this implementation.
