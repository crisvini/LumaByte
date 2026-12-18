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

Test D remains **FAILED** after the owner-authorized post-fix attempts recorded below. Neither produced a disconnect result. Test E remains **PENDING** and was not run. Do not repeat Test D automatically or mark Stage 2 complete. The previous physical failure evidence above remains unchanged. The owner later confirmed Corrugated blue and normal typing after reconnecting. Continuous RGB remains disabled, the qualified color remains `#FE0000`, and the Session 0 production access check remains a separate Stage 7 requirement.

---

## Owner-authorized post-fix physical disconnect attempt — 2026-12-17

This is the one post-fix bounded physical operation authorized for Test D. It does not replace or remove either earlier Test D failure record above.

### Preflight and configuration

- The reviewed native removal fix was rebuilt as x64, and all seven native removal lifecycle tests passed before this run.
- Read-only helper discovery found the supported collection in the interactive session. No GHOUL, SignalRGB, or OpenRGB process was running. The owner confirmed normal typing and the blue Corrugated baseline.
- The isolated `PeripheralManager` harness used only `#FE0000` with a 3,000 ms maximum duration, 2-frame cap, 1,200 ms interval, 7 reports per frame, 64-byte reports, 200 ms per-report timeout, and 1,000 ms per-frame deadline. The production service, scheduled task, and port 4780 were not used or changed.
- After the first complete frame was acknowledged, the owner was immediately instructed to disconnect the keyboard.

### Protocol and cleanup evidence

- Started 2026-12-17 19:44:03.390 and completed 19:44:04.646 local time (UTC−03:00). The first complete frame was acknowledged 48.54 ms after the operation began.
- The operation completed 2 frames: 14 of 14 reports were submitted and acknowledged. All reports were 64 bytes and passed the manager's correlated reply validation. Measured per-report acknowledgement latency ranged from 1.81 to 2.74 ms. No retry, replay, or restoration command occurred.
- Terminal operation state was `succeeded` with `frame-limit`, not a disconnect result. Total duration was 1,256.27 ms; transmission ended at 1,254.07 ms; cleanup took 2.21 ms. The 3,000 ms deadline was not reached.
- The manager closed the HID handle and helper; no helper process remained. The operation generation advanced from 1 to 3 as the temporary operation opened and then closed its connection; this does not establish disconnect-triggered invalidation. A subsequent read-only discovery found the supported collection and sent no reports.

### Test D result

**Failed.** The second frame was transmitted before the helper reported a disconnect, so this run does not verify receipt of a physical removal notification, suppression of the second frame, disconnect-triggered generation invalidation, no automatic resume after reconnection, or the in-flight uncertain-delivery path. Because all 14 reports were acknowledged, there was no uncertain report in this run. The first frame and cleanup completed within the configured bounds, but those results do not pass the disconnect criterion. No Test E operation was started.

The owner's exact disconnect timing and post-run visual restoration/normal-typing confirmation remain pending. The read-only rediscovery confirmed the keyboard was present at that later check. Do not mark Stage 2 complete or enable continuous RGB. Keep the Session 0 production access check as a separate Stage 7 requirement.

## Verification after the post-fix attempt — 2026-12-17

- The native x64 helper rebuild passed and validated the PE architecture. All seven native removal lifecycle tests passed.
- `npm run typecheck` and `npm run lint` passed. The full Vitest run passed all 227 tests, including automated deadline tests.
- The PoC/backend/CLI tests passed 80 tests with one platform-inapplicable test skipped. The fictional credential-store test passed.
- The full `npm test` command did not complete successfully: `test:management` stopped when its live Task Scheduler check found an existing `LumaByte` task not recognized as owned by this checkout. The check reported that it left the task unchanged. The suite was run with a temporary process-local Local AppData root; the task, production data, and DPAPI credentials were not modified. The native tests were run separately and passed.
- The first sandboxed `npm test` attempt also had environment-only failures in the restricted-token pipe check and temporary development log write; both passed in the expanded run before the separate live-task ownership failure.

## Owner-coordinated Test D retry — 2026-12-17

This was a second post-fix attempt, using the same approved values and only `#FE0000`. The operation paused after the first complete frame while awaiting the owner's confirmation of the manual disconnect. Its bounded wait expired before that response arrived, so the helper did not poll for removal and the operation did not test disconnect handling.

### Protocol and cleanup evidence

- The first frame was acknowledged 47.03 ms after the operation began. One frame completed with 7 of 7 correlated ACKs. The seven report acknowledgement latencies ranged from 1.85 to 2.93 ms; each report was 64 bytes with a 200 ms timeout.
- No second frame was attempted. No retry, replay, or restoration command occurred. The terminal result was `succeeded` with `insufficient-time`, not `disconnect`.
- Total duration was 2,931.76 ms; the transmission timer ended at 2,929.57 ms; cleanup took 2.19 ms. The 3,000 ms deadline was not reached. The HID helper terminated and no helper process remained.
- The runner's owner-action wait expired before the owner's confirmation, so no post-disconnect HID poll occurred. Disconnect-notification receipt, disconnect-triggered generation invalidation, and no automatic resume after reconnect were not verified.

### Physical observation and disposition

The owner subsequently confirmed disconnecting and reconnecting the cable, then confirmed that Corrugated blue lighting and normal typing had returned. Read-only discovery after reconnect found the supported collection and sent no reports. This confirms restoration and typing after reconnect, but it does not establish when unplugging occurred relative to the operation or prove the helper handled a removal notification.

**Test D remains failed/unverified. Test E was not run and no commit was created.** Keep Stage 2 incomplete and continuous RGB disabled. No further physical write was performed.

---

## Prior Stage 2 disposition — 2026-12-17

### Test D — `WAIVED_BY_OWNER`

The owner waived another physical disconnect test. The original physical failure recorded under Test D remains permanently in this history. The post-fix physical attempts above did not produce a disconnect result, so physical disconnect behavior was **not revalidated after the code correction**. Do not report Test D as physically passed. The native removal lifecycle regression tests passed, including removal observed before and during polling, the check-to-submission boundary, in-flight submission ordering, close with a pending notification, fresh-connection state, and callback/submission ordering.

### Test E — failed; graceful shutdown not validated

The isolated run used the real `PeripheralManager`, `WindowsHidTransport`, and an x64 native helper built from the real helper source with a temporary test-only synchronization marker after the actual Output call. The approved settings were unchanged: `#FE0000`, 3,000 ms maximum duration, 2-frame maximum, 1,200 ms interval, 7 reports per frame, 64-byte reports, 200 ms per-report timeout, and 1,000 ms frame deadline. The manager opened the verified Mancer Ghoul MK2 revision 0103 collection in an interactive x64 process. The last owner-reported visual state was blue Corrugated with normal typing; no fresh visual observation was available at Test E start.

The helper marker was emitted only after `HidD_SetOutputReport` returned success for the first 64-byte report. The isolated runner then sent `SIGTERM` to itself, but Windows Node exited with code 1 instead of dispatching the registered shutdown handler. Consequently the actual Fastify close hook and `PeripheralManager.stop()` did not run. The runner ended before writing its measurements: exact report, signal, cancellation, and helper-exit timestamps were not retained, and no graceful-shutdown or bounded-cleanup duration is available.

One report was accepted by the HID Output API. The manager recorded no correlated device ACK before process exit; the report delivery is **uncertain**. No retry was issued. Because graceful shutdown never began, this run does not prove cancellation through the application lifecycle, suppression of later scheduling after shutdown, or that the application awaited helper cleanup. A follow-up read-only process initialization opened the same collection, submitted zero HID reports, and shut down its helper; no old operation resumed. No helper process remained at that check, which confirms eventual OS handle release but does not prove bounded cleanup by the failed Test E lifecycle. No visual restoration or post-run typing observation was recorded, and no restoration command was sent.

The production service, scheduled task, and port 4780 were not used or changed. The production listener remained present throughout. No other known RGB controller process was running during preflight.

### Automated evidence after the Test E attempt

- Native removal lifecycle suite: passed all 7 lifecycle cases.
- `npm exec -- vitest run tests/unit/peripheral-manager.test.ts tests/unit/windows-hid-transport.test.ts`: 2 files, 80 tests passed. This includes automated disconnect suppression, uncertain-delivery, cancellation, shutdown cleanup, and no-replay coverage.
- `npm run typecheck`: passed.
- `npm run lint`: passed.
- `npm run test:web`: 29 files, 227 tests passed. Windows management-pipe security coverage ran through the full Vitest suite.
- `npm run test:poc`: 80 passed, 1 platform-inapplicable test skipped; backend and CLI checks passed.
- `npm run test:powershell`: passed using a fictional key. `npm run test:management`: passed and reported that no installed task was changed.
- Native x64 helper rebuild: passed and validated PE x64 architecture.
- `npm run build`: passed strict typecheck and production web/server builds; Vite emitted its existing large-chunk advisory.
- A read-only post-attempt manager initialization connected successfully, sent zero reports, and released its helper.

### Current Stage 2 status

**Stage 2 remained incomplete at that time because Test E failed before graceful application shutdown.** Test D is `WAIVED_BY_OWNER`, not passed. Its original failure is retained, and physical disconnect behavior remains unverified after the correction. The existing automated disconnect and no-replay regressions passed. The current disposition follows below.

## Corrected Test E and restricted Stage 2 closure — 2026-12-17

The owner explicitly authorized one new physical shutdown execution using the same bounded profile: `#FE0000`, 3,000 ms maximum duration, at most two frames, 1,200 ms between frame starts, a 200 ms report timeout and a 1,000 ms frame deadline. The earlier unacknowledged report remains uncertain; the earlier failed operation was not resumed or retried.

The corrected isolated harness starts the real `PeripheralManager` and a Fastify application built with `buildServer`, without opening a listener or using the production service. After the manager records the first complete frame, the harness notifies its parent only after entering the inter-frame wait. The parent sends an IPC shutdown message, which calls `server.close()` and awaits the real Fastify close hook wired to `PeripheralManager.stop()`. It does not use a signal or forced termination to trigger application shutdown. The normal production server currently does not compose the keyboard manager, so this validates the isolated application composition, not the running production service. Before accessing hardware, the same parent/child IPC and close-hook path passed with a simulated HID transport.

| Physical evidence | Result |
| --- | --- |
| Transport and context | Real Windows HID transport and native x64 helper, interactive nonzero Windows session; no competing GHOUL, OpenRGB or SignalRGB process detected |
| Requested and encoded RGB | `#FE0000` / `#FE0000` |
| Before shutdown | One frame attempted and acknowledged; seven reports submitted and seven correlated ACKs validated by the manager |
| Shutdown | IPC received while the manager was waiting for its next frame; Fastify close hook ran and the manager returned `cancelled` with shutdown as the reason |
| Later output | Seven total submissions, including after an additional 1,300 ms observation window; no second frame, retry, replay or restoration command |
| Cleanup | 5.19 ms from IPC receipt through application close; transport abort completed and awaited helper termination; manager ended disconnected |
| Timing | 85.03 ms transmission and 89.05 ms operation through cleanup, as measured by the manager; the 3,000 ms duration boundary was not reached |
| Release and reinitialization | A fresh read-only manager initialization reopened the verified collection, waited 1,300 ms and submitted zero reports, then closed; the isolated Node process exited normally with code zero |
| Visual and typing evidence | No owner observation was reported for this run; visible color, restoration and typing are not claimed |

The existing transport cancellation path force-terminates its native helper during `abort()` and waits for its exit; the application itself was shut down through IPC and its close hook. Successful reopening provides evidence of handle release after cleanup, not a measured physical restoration time. The interrupted in-flight-report shutdown scenario remains unverified physically; this execution intentionally cancelled between complete frames.

The focused automated checks passed: simulation harness, 80 PeripheralManager and Windows HID transport tests, all seven native removal lifecycle cases, strict typecheck, lint, and native x64 helper build. No broad test campaign was run for this closure.

**Stage 2 is closed only under the owner's restricted validation scope.** Test D remains `WAIVED_BY_OWNER`, not passed: the original failure remains above, and physical disconnect behavior was not revalidated after the native fix. The physical 3,000 ms duration boundary and visual restoration timing remain unmeasured. Continuous RGB stays disabled in the capability profile and production composition. Only temporary single-frame `#FE0000` remains qualified; other colors and advanced controls remain unverified. Ongoing RGB and Stage 5 shared-color release gates remain open, and the separate Session 0 production vendor HID gate remains assigned to Stage 7. No subsequent stage, merge or push is authorized by this closure.

## Later Stage 5 physical qualification — 2026-12-18

This dated follow-up records Stage 5's bounded continuous-RGB qualification after the Stage 2 closure above. It does not repeat or alter Test D or Test E, and does not change Test D's `WAIVED_BY_OWNER` disposition or the restricted Stage 2 closure.

The identity-bound development-session runner used the existing `PeripheralManager`, `WindowsHidTransport`, and the authorized 3,000 ms / two-frame / 1,200 ms profile. Its natural run completed after 3,012 ms with two complete frames, 14 correlated ACKs, 1,203 ms between frame starts, bounded cleanup, and no later reports during the observation window or read-only reconnect. After a five-second countdown, the owner observed red for approximately three seconds; the blue `Corrugated` effect returned naturally and typing remained normal.

After another five-second countdown, the cancellation run completed one frame with seven correlated ACKs, waited 200 ms in the inter-frame interval, and returned `cancelled`. Cleanup completed in 2.3 ms and no later report was submitted during the 4,300 ms observation window. The owner observed red during cancellation, followed almost immediately by blue `Corrugated`; typing remained normal. The initial operations whose visual changes the owner missed were complete and certain; these were new explicitly requested visual-qualification operations, not retries. No uncertain frame was replayed.

Stage 5's physical duration, cancellation, no-late-report, natural restoration, and typing criteria passed. Production keyboard enablement and production continuous RGB remain blocked pending the separate Stage 7 Session 0 vendor HID gate. The successful Stage 4 validation and earlier lamp CCT result remain unchanged.

## Stage 6 RGB range qualification — 2026-12-18

This addendum records the owner-authorized Stage 6 RGB range qualification. It does not change Stage 2 Test D's `WAIVED_BY_OWNER` disposition, repeat Test D or Test E, or alter their historical evidence. It also does not repeat the successful Stage 4/5 browser, mixed-dispatch, CCT, cancellation, or restoration tests.

The isolated Windows validation runner used the registered Mancer Ghoul MK2 revision `0103`, identity-bound native x64 helper, existing `PeripheralManager`, no detected competing RGB application, and a read-only preflight with zero output reports. It did not use the production service, scheduled task, production data, or port `4780`. Blue Corrugated and normal typing were confirmed as the baseline. Before each visual test the owner sent explicit `READY`; every test had a five-second countdown. The runner required a complete seven-report correlated protocol frame before testing new values, then used the existing bounded 3,000 ms/two-frame/1,200 ms RGB operation. It made no retry after uncertain delivery.

| Color | Protocol qualification | Bounded transmission | Owner visual observation |
| --- | --- | --- | --- |
| `#FF0000` | 7/7 correlated ACKs | 3,012 ms; 2/2 frames; 14/14 ACKs | Red visible; blue Corrugated returned; typing normal |
| `#00FF00` | 7/7 correlated ACKs in the earlier single-frame test | 3,006 ms; 2/2 frames; 14/14 ACKs after the manager fix | Green visible; blue Corrugated returned; typing normal |
| `#0000FF` | 7/7 correlated ACKs | 3,008 ms; 2/2 frames; 14/14 ACKs | Blue visible; blue Corrugated returned; typing normal |
| `#4080C0` | 7/7 correlated ACKs | 3,004 ms; 2/2 frames; 14/14 ACKs | Mixed color visible; blue Corrugated returned; typing normal |
| `#FFFFFF` | 7/7 correlated ACKs | 3,004 ms; 2/2 frames; 14/14 ACKs | White visible; blue Corrugated returned; typing normal |
| `#010000` | 7/7 correlated ACKs | 3,004 ms; 2/2 frames; 14/14 ACKs | Minimum red visible; blue Corrugated returned; typing normal |
| `#000100` | 7/7 correlated ACKs | 3,008 ms; 2/2 frames; 14/14 ACKs | Minimum green visible; blue Corrugated returned; typing normal |
| `#000001` | 7/7 correlated ACKs | 3,006 ms; 2/2 frames; 14/14 ACKs | Minimum blue visible; blue Corrugated returned; typing normal |

Across qualification the runner recorded 22 complete acknowledged frames and 154/154 reports, successful bounded cleanup, zero output reports on each read-only reconnect, and no late reports. The owner confirmed each batch observation: all primaries, mixed and white, and the three minimum single-channel values appeared; blue Corrugated returned after each and typing remained normal. Protocol acknowledgements are still not represented as RGB readback; the application's keyboard observation remains unknown.

During the first green sequence, its seven-report frame was acknowledged and the owner saw green, but a following bounded operation failed busy before submitting any report. Inspection showed an operation-resolution race: completion became visible just before the manager cleared its active-task slot. The manager now resolves the operation only after clearing that slot. The original single frame was not resent. A later read-only reconnect sent zero reports, and a new explicitly authorized green bounded test passed after its own READY and countdown.

The physically qualified profile is temporary nonblack RGB with each channel from 0 through 255. All-zero black remains unavailable because it can represent lighting off, for which no independent safe restoration path has been established. The native-effect, brightness, speed, direction, effect-specific color, lighting-power, persistence, and per-key/zone write families remain unqualified and unavailable. Production keyboard enablement and production continuous RGB remain blocked until Stage 7.

## Stage 7 production lifecycle validation — 2026-12-18

This production addendum records new checks from the installed Password/AtLogon Session 0 task and packaged x64 helper. It does not revise Test D's `WAIVED_BY_OWNER` disposition, the recorded disconnect failure, or Test E's restricted historical closure.

The real production interface applied individual `#FFFFFF` and mixed-group `#4080C0` through the qualified 3,000 ms/two-frame/1,200 ms profile. Each keyboard request returned 14/14 correlated report ACKs across two frames. The owner saw white or `#4080C0` as requested; blue `Corrugated` returned naturally and typing remained normal. For the mixed operation both lamps independently confirmed, visibly showed the shared color, then returned to their original red state. Lamp state confirmations and keyboard ACKs do not serve as keyboard color readback.

The production Cancel control was exercised with `#FF0000`. The first full frame produced 7/7 ACKs; cancellation returned HTTP 200, the final operation status was `cancelled`, and a 1,500 ms observation period found no second frame or later report. The owner saw brief red followed by blue `Corrugated` and confirmed normal typing. The production composition now forwards progress, operation ID, and the abort signal through the adapter; the regression is covered by `keyboard-execution-adapter.test.ts`.

A graceful restart was performed through `scripts/lumabyte.ps1` with peripheral mode set to `read-only`. No lighting command was issued on startup or reconnect. The task returned healthy, the registered keyboard reopened read-only, both lamps retained their known red state, and the owner reported blue `Corrugated` and normal typing. The lamp and keyboard histories showed no replay. These production lifecycle observations supplement, and do not replace, the earlier isolated Stage 2 Test E evidence.
