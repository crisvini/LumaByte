# Ghoul MK2 RGB physical validation procedure

## Authorization and scope

This procedure is for a separately owner-authorized physical HID Output test. Stage 2 implementation and automated tests do not authorize or perform a physical lighting write. The current engine permits one explicit temporary `#FE0000` frame and keeps repeated transmission disabled.

Use the verified vendor collection only. Keep GHOUL, OpenRGB, and other RGB controllers closed during each run. Do not reset, unlink, reconfigure, or power-cycle the keyboard. Do not test persistence, effects, brightness, speed, direction, or per-key output.

## Before each test session

1. Confirm the keyboard is typing normally and record the owner-visible baseline effect and color. The previously reported baseline was the blue `Corrugated` effect.
2. Confirm no other RGB application is open and that the selected device is the verified Ghoul MK2 revision.
3. Start with a single frame. Do not continue if output acknowledgement, keyboard operation, or expected restoration is missing.
4. Record normalized outcomes only. Keep raw HID reports, device paths, instance identifiers, serials, and driver details out of the record.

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

Repeated transmission remains disabled in the Stage 2 engine. A separate owner authorization and test implementation are required before exercising it. Before that test begins, agree on a maximum duration and a hard frame-count limit. Then validate:

1. One repeated frame is active at a time, with no catch-up frames after a missed schedule.
2. Normal completion at the approved duration.
3. Cancellation during an inter-frame wait and during report transmission.
4. Device disconnect during transmission.
5. Application shutdown during transmission.
6. Automatic return of the original effect after normal completion, cancellation, disconnect, and shutdown.

Stop on an uncertain reply, timeout, missing frame, unexpected lighting, or loss of keyboard input. Do not resend a partial or uncertain frame. Do not invent a restoration command. If the original effect does not return, leave the device untouched and ask the owner to restore the recorded baseline through the vendor UI.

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

Stage 2 physical validation succeeded for the explicitly temporary, single-frame whole-board `#FE0000` behavior. The qualified requested-color profile remains restricted to `#FE0000`; continuous transmission remains disabled. These results do not qualify an ongoing RGB release.

The following release requirements remain open and need their own approved implementation and physical evidence:

- Sustained visible RGB output with an owner-approved maximum duration.
- Bounded frame scheduling and cancellation during an inter-frame wait and during report transmission.
- Safe behavior and restoration after normal completion, cancellation, disconnect, and application shutdown.
- Vendor HID access and acknowledgement in the supported production context, including the Session 0 release gate.

Until those gates pass, describe keyboard RGB only as a temporary single-frame override. Do not enable continuous RGB or begin Stage 3 as part of this validation record.
