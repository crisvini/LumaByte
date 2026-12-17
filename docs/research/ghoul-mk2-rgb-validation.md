# Ghoul MK2 RGB physical validation procedure

## Authorization and scope

This procedure is for a separately owner-authorized physical HID Output test. Stage 2 implementation and automated tests do not authorize or perform a physical lighting write. The only physically qualified color remains `#FE0000`. The single-frame action remains unchanged. The bounded continuous sender is internal, has no approved configuration in production, and remains disabled in the capability profile.

Use the verified vendor collection only. Keep GHOUL, OpenRGB, and other RGB controllers closed during each run. Do not reset, unlink, reconfigure, or power-cycle the keyboard. Do not test persistence, effects, brightness, speed, direction, or per-key output.

## Before each test session

1. Confirm the keyboard is typing normally and record the owner-visible baseline effect and color. The previously reported baseline was the blue `Corrugated` effect.
2. Confirm no other RGB application is open and that the selected device is the verified Ghoul MK2 revision.
3. For single-frame color qualification, start with one frame. Do not continue if output acknowledgement, keyboard operation, or expected restoration is missing.
4. Record normalized outcomes only. Keep raw HID reports, device paths, instance identifiers, serials, and driver details out of the record.

## Continuous transmission authorization and limits

Before any physical repeated-transmission test, obtain separate owner authorization for the test and record the owner-agreed values for all three required settings:

- Maximum operation duration.
- Hard maximum frame count.
- Frame scheduling interval.

The owner must explicitly agree to the maximum duration and frame-count limit before any physical test of continuous transmission. The scheduling interval also must be supplied explicitly; it has no default. No duration or cadence has been physically approved yet. Do not choose values from the OpenRGB capture timing or use a test fixture value as hardware approval. If the reviewed configuration is absent or invalid, the request must remain disabled and produce no HID reports.

The internal sender accepts only `#FE0000`. It prepares one HID session, transmits complete frames sequentially, and closes the session after transmission. Each frame keeps the existing 200 ms per-report timeout and one-second frame ceiling. It will not start a frame unless at least one full frame budget remains, will skip missed scheduling intervals, and will not replay a partial or uncertain frame. The configured duration bounds preparation, waiting, and report transmission. Bounded helper cleanup is recorded separately and does not prove visual restoration.

## Color qualification matrix

Run one requested color at a time. For every request, record the requested RGB, encoded device RGB, whether all seven reports received matching status `00` replies, the owner's visual observation, and whether the baseline effect returned. A USB acknowledgement is protocol evidence; it does not prove the requested visible color.

| Order | Requested RGB | Purpose |
| --- | --- | --- |
| 1 | `#FE0000` | Reproduce the only locally visually confirmed color. |
| 2 | `#FF0000` | Qualify the red upper endpoint independently. |
| 3 | `#00FE00` | Verify visible green at the captured channel value. |
| 4 | `#00FF00` | Qualify the green upper endpoint independently. |
| 5 | `#0000FE` | Verify visible blue at the captured channel value. |
| 6 | `#0000FF` | Qualify the blue upper endpoint independently. |
| 7 | `#4080C0` | Check a blended, nonsymmetric color and channel order. |
| 8 | `#010203` | Check low intensity without assuming visibility or linear scaling. |

Begin with `#FE0000`. Continue through the remaining colors only if the owner authorizes continuing and the prior request completed as expected. Promote only individually verified values into a capability profile. Do not clamp or substitute a nearby color.

## Temporary duration and recovery

For each initially qualified single-frame color, measure the time from the first visible change until the prior effect returns. Record the observed duration as an owner observation, not a firmware guarantee. Verify normal typing before and after the frame.

The bounded implementation is present, but physical repeated transmission remains unqualified and disabled unless an explicitly reviewed configuration is supplied. A separate owner authorization is required before exercising it. Record the approved duration, frame-count limit, and scheduling interval before the run. Run one scenario at a time:

1. Record the baseline `Corrugated` effect and normal typing.
2. Run to normal completion using the approved limits. Verify the frame-count cap and maximum duration, then observe whether the original effect returns naturally.
3. Cancel during the wait between complete frames. Confirm that no later frame is sent.
4. Cancel during report transmission. Treat the interrupted frame as uncertain and confirm no later report or frame is sent.
5. Perform the owner-approved disconnect scenario. Confirm scheduling stops, the connection generation is invalidated, and the operation is not replayed after reconnect.
6. Shut down the application during transmission. Confirm bounded helper termination and handle release, with no replay on a later startup.
7. After each scenario, observe whether the original effect returns naturally and verify normal keyboard typing.

Stop on an uncertain reply, timeout, missing frame, unexpected lighting, or loss of keyboard input. Do not resend a partial or uncertain frame. Do not issue an effect-selection or restoration command. If the original effect does not return, leave the device untouched and ask the owner to restore the recorded baseline through the vendor UI.

## Evidence record

Keep these observations separate:

- **Requested RGB:** the color the owner selected.
- **Encoded device RGB:** the bytes placed in active captured slots; inactive captured slots remain zero.
- **USB acknowledgement:** each reply's validated report ID, command, request checksum, payload length, offset, and status.
- **Physically observed color:** the owner's visual report. This is not a colorimeter measurement or device readback.
- **Observed duration and restoration:** owner-timed visible behavior after the temporary frame.

Fixture tests can verify frame bytes, checksums, reply correlation, queue ordering, timeouts, and cancellation handling. They cannot establish visible color, visible duration, effect restoration, Session 0 write access, or continued keyboard usability.

## Recorded physical run — 2026-12-17

The owner explicitly authorized one temporary `#FE0000` frame. The run used the existing `PeripheralManager` in the interactive Windows x64 session (Session 1) against the verified Mancer Ghoul MK2, revision `0103`, interface `MI_01` collection. The owner reported the blue `Corrugated` baseline and normal typing before the run. No competing RGB controller was found in the final preflight.

| Evidence | Result |
| --- | --- |
| `PeripheralManager.applyTemporaryRgb` calls | 1, with `{ r: 254, g: 0, b: 0 }` |
| Requested RGB | `#FE0000` |
| Encoded RGB | `#FE0000` |
| HID Output reports | 7 sequential reports, each 64 bytes |
| Matching acknowledgements | 7 of 7; all passed report ID, command, checksum, payload length, offset, and status `00` validation |
| Per-report timeout budget | 200 ms for each report |
| Complete operation duration | 73.17 ms, measured from the API call through helper cleanup |
| Final operation state | `acknowledged`; no error or timeout |
| Cleanup | HID handle closed; helper terminated; transport reported released; final manager state `disconnected` |
| Automatic retry or replay | None |
| Other RGB commands | None |

The protocol result does not establish visible color. Owner confirmation after the run remains pending for visible red, return of the blue `Corrugated` effect and its observed duration, and normal typing. Do not record those outcomes until the owner reports them.

### Owner-requested visual confirmation run — 2026-12-17

After reporting that the first run had not been observed, the owner requested one additional `#FE0000` frame to view the result. This was one new request, not a retry of a failed or uncertain operation. The immediate preflight again found no competing RGB controller, and the existing manager identified and opened the same verified collection in interactive Session 1.

| Evidence | Result |
| --- | --- |
| `PeripheralManager.applyTemporaryRgb` calls | 1, with `{ r: 254, g: 0, b: 0 }` |
| Requested / encoded RGB | `#FE0000` / `#FE0000` |
| HID Output reports | 7 sequential reports, each 64 bytes |
| Matching acknowledgements | 7 of 7; all passed report ID, command, checksum, payload length, offset, and status `00` validation |
| Per-report timeout budget | 200 ms for each report |
| Complete operation duration | 55.76 ms, measured from the API call through helper cleanup |
| Final operation state | `acknowledged`; no error or timeout |
| Cleanup | HID handle closed; helper terminated; transport reported released; final manager state `disconnected` |
| Automatic retry or replay | None |

The owner confirmed that red was visible, the blue `Corrugated` effect returned, and typing remained normal after this run. The owner did not measure the time until the original effect returned.

## Stage 2 disposition and open release gates

Stage 2 physical validation succeeded for the explicitly temporary, single-frame whole-board `#FE0000` behavior. The qualified requested-color profile remains restricted to `#FE0000`. The bounded continuous sender is implemented internally with required explicit limits, but no duration, frame count, or cadence is approved for production and no continuous physical test has been performed. The capability profile remains disabled. The existing single-frame result does not qualify an ongoing RGB release.

The following release requirements remain open and need their own approved implementation and physical evidence:

- Sustained visible RGB output with an owner-approved maximum duration.
- Bounded frame scheduling and cancellation during an inter-frame wait and during report transmission.
- Safe behavior and restoration after normal completion, cancellation, disconnect, and application shutdown.
- Vendor HID access and acknowledgement in the supported production context, including the Session 0 release gate.

Until those gates pass, describe keyboard RGB only as a temporary single-frame override. Do not enable continuous RGB or begin Stage 3 as part of this validation record.

## Recorded owner-authorized bounded-transmission battery — 2026-12-17

This current record supersedes the earlier pre-run statements that no repeated-transmission test had been performed. The physical gate did not complete: Test D failed and Test E was not run. Do not mark Stage 2 complete or enable continuous RGB.

### Approved configuration and preflight

The owner authorized this exact configuration for the battery. No values or colors were changed:

| Setting | Value |
| --- | ---: |
| Requested and encoded RGB | #FE0000 |
| Maximum operation duration | 3,000 ms |
| Maximum frames | 2 |
| Frame scheduling interval | 1,200 ms |
| Reports per frame | 7 |
| Report size | 64 bytes |
| Per-report timeout | 200 ms |
| Per-frame deadline | 1,000 ms |

The x64 helper and interactive nonzero Windows session were verified. The helper's read-only discovery validated VID/PID 320F:5078, revision 0103, interface MI_01, collection Usage Page FF1C and Usage 0092, report ID 0x04, and 64-byte Input and Output reports. The owner confirmed normal typing and the blue Corrugated baseline. No GHOUL, SignalRGB, or OpenRGB process was running. Windows did report the Logitech LampArray service running; the owner stated the attached Logitech mouse has no LEDs and no Logitech lighting application was open. The service was left untouched. The Ghoul was accessed through its verified vendor-specific collection. All writes used an isolated PeripheralManager harness, not the production service; the scheduled task and port 4780 instance were not touched.

The operation duration cap was configured but not reached: normal completion stopped at the two-frame cap after about 1.26 seconds. The evidence therefore does not measure behavior at the full 3-second boundary. Times below are local São Paulo time (UTC-03:00). Operation duration is measured from API call through cleanup. Cleanup duration is the monotonic difference between operation elapsed time and transmission elapsed time.

### Test A — Normal completion

- Started 2026-12-17 16:46:55.595; ended 16:46:56.855.
- Protocol: 2 frames attempted and completed; 14 reports submitted and 14 valid ACKs. Every report passed report ID, command, checksum, payload length, offset, and status 00 validation. No retry, replay, or restoration command.
- Duration: 1,260.71 ms total; transmission ended at 1,257.85 ms; cleanup 2.86 ms. Terminal state succeeded at the configured frame limit. Helper and HID resources were released.
- Owner observation: red was visible; Corrugated returned spontaneously; typing remained normal. No anomaly was reported. Time to visual restoration was not measured.

### Test B — Cancellation between frames

- Started 2026-12-17 16:49:53.380; ended 16:49:53.532. Cancellation was triggered 100 ms after the first complete frame, inside the 1,200 ms inter-frame interval.
- Protocol: 1 frame attempted and completed; 7 reports submitted and 7 valid ACKs; no second frame or later report. No retry, replay, or restoration command.
- Duration: 152.06 ms total; transmission ended at 150.26 ms; cleanup 1.80 ms. Terminal state cancelled, generation invalidated, and the helper and HID resources were released. A concurrent new operation during cleanup was rejected as busy.
- Owner observation: Corrugated returned spontaneously and typing remained normal. Red visibility during this scenario was not separately reported. No anomaly was reported.

### Test C — Cancellation during report transmission

- Started 2026-12-17 16:50:32.315; ended 16:50:32.354. Cancellation was triggered after the second report was submitted to the helper.
- Protocol: 1 frame attempted, 0 complete; 2 report submissions, 1 valid ACK, and the in-flight report had uncertain delivery. No later report or frame, retry, replay, or restoration command.
- Duration: 38.97 ms total; transmission ended at 38.74 ms; cleanup 0.24 ms. Terminal state uncertain as required for the partial frame; generation invalidated; helper and HID resources released. A new operation attempted while cleanup was pending was rejected as busy.
- Owner observation: Corrugated returned spontaneously, typing remained normal, and no anomaly was reported. Red visibility during the partial frame was not separately reported.

### Test D — Physical disconnect

- Started 2026-12-17 16:52:48.281; ended 16:52:49.722. The owner disconnected the keyboard manually after seeing red.
- Protocol: 2 frames attempted, only the first completed; 8 reports submitted to the helper and 7 valid ACKs. The first report of frame 2 timed out without an ACK, so its delivery is uncertain. The scheduled second frame started despite the physical disconnect; the operation stopped after that report timed out, and no further report, retry, replay, or restoration command occurred.
- Duration: 1,441.15 ms total; transmission ended at 1,440.91 ms; cleanup 0.24 ms. Terminal state uncertain with report-timeout / uncertain-delivery, generation invalidated, and helper and HID resources released. A concurrent new operation during cleanup was rejected as busy.
- Result: failed. The required disconnect detection did not stop the next scheduled frame before its first report. Do not repeat this uncertain operation.
- Owner observation: red was visible and no abnormal lighting was seen before disconnect. After manual reconnection, the owner confirmed the keyboard was identified, Corrugated blue had returned, and typing was normal. Whether Corrugated returned before reconnection and the return duration were not established. A subsequent read-only helper discovery again validated the supported collection; it sent no HID reports.

### Test E — Application shutdown

Pending; not run because the battery stopped after Test D failed. No physical reports were sent for Test E, and no pass is claimed.

## Current Stage 2 disposition

Stage 2 physical validation is incomplete. Tests A, B, and C met their protocol and recovery criteria. Test D failed the disconnect scheduling criterion, and Test E remains pending. The only requested color in this record was #FE0000. Keep the continuous capability disabled. The 3,000 ms duration boundary was not reached, visual restoration times were not measured, all other colors and advanced lighting controls remain unverified, and the Session 0 production-access gate remains a separate Stage 7 requirement.

## Automated verification — 2026-12-17

- Portable Node.js 24.24.0 and npm 11.21.3 were used with a process-local PATH.
- npm run typecheck passed.
- npm run lint passed.
- Targeted peripheral verification passed: 4 test files, 89 tests.
- npm test passed: 29 Vitest files and 220 tests; 80 Node/PoC tests passed and 1 platform-inapplicable test was skipped; credential-store and management-script checks passed. The management checks did not change the installed task.
- npm run build:server passed before the physical battery to prepare the isolated harness.
- git diff --check passed after the final documentation diff was added.

## Disconnect-detection corrective change — 2026-12-17

### Confirmed code defect and reproduction

The native helper's `pollConnected()` used `removalObserved_.exchange(false)`. That consumed a removal already pending at the start of polling. More importantly, a callback arriving after that exchange, while descriptor or collection checks were running, left the poll free to return connected. The report path then called `HidD_SetOutputReport` without a synchronized final gate. The same unguarded interval existed between a successful poll and report submission. This explains how a later frame's first report could be submitted after the device removal event had been observed.

A deterministic native regression reproduced the original polling algorithm by delivering the callback during the remaining poll checks; the pre-fix lifecycle returned connected and allowed submission. This confirmed the code defect. The original physical run did not timestamp the callback itself, so it cannot establish which exact instruction interleaving occurred during Test D.

### Corrective implementation

- Each opened HID handle owns a separate atomic removal lifecycle and notification context tied to its exact device-instance ID. The callback verifies that ID before recording removal.
- Removal remains sticky for that handle. Polling checks it before and after descriptor and collection validation. The state is not reset while the handle or notification registration remains active.
- An atomic compare-and-exchange gates each `HidD_SetOutputReport` call against removal. If removal wins, the helper returns `REPORT_NOT_SUBMITTED`; the transport invalidates and terminates that helper. If submission crossed the atomic boundary first, that already-in-flight report may remain uncertain, and no following report can begin.
- Notification registration failure now fails `OPEN` safely. Unregistration and handle-close failures leave the lifecycle closed and prevent handle reuse. A subsequent operation must use a fresh helper, discovery, descriptor validation, and matching path and instance identity.
- The manager classifies a report explicitly rejected before submission as failed when no report from that frame was acknowledged. In-flight or partially acknowledged frame delivery remains uncertain. Generation invalidation, awaited bounded cleanup, and no automatic retry or replay are preserved.

The atomic boundary orders software submission against the removal callback. It cannot prevent a physical unplug from racing before Windows delivers that notification.

### Automated evidence and physical status

The pre-fix deterministic regression failed as expected. After the correction, all seven portable native lifecycle cases passed. Focused PeripheralManager, Windows transport, and helper integration verification passed: 3 Vitest files and 84 tests. `npm run typecheck` and `npm run lint` passed. The full `npm test` passed: 29 Vitest files and 227 tests; 80 PoC/backend/CLI tests passed and one platform-inapplicable test was skipped; credential-store, management, and native lifecycle checks passed. The management checks made no change to the installed task. `npm run build` passed, including strict typecheck and production web/server builds; Vite emitted a bundle-size advisory. The separate native x64 helper build passed and validated the PE architecture. Neither the helper nor any HID report was run against the keyboard for this fix.

Test D remains **FAILED** until the owner reviews this fix and authorizes a new physical disconnect test. Test E remains **PENDING** and was not run. Do not repeat Test D automatically or mark Stage 2 complete. The previous physical failure evidence above remains unchanged; physical revalidation must separately confirm lighting restoration and normal typing. Continuous RGB remains disabled, the qualified color remains `#FE0000`, and the Session 0 production access check remains a separate Stage 7 requirement.

---
