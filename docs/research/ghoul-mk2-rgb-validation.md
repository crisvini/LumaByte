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
