# Stage 8 lighting investigation

## Current status

Phase 8.2 implementation is complete as a development candidate. Sustained static RGB and one live whole-board software Rainbow effect have bounded physical observations on the registered revision `0103`; native configuration commands remain unqualified. Stage 7 remains the production baseline. Stage 8 is not deployed and Phase 8.3 has not started.

## Evidence carried forward

The registered Ghoul MK2 revision `0103` accepts the `0x12` whole-board RGB frame as seven 64-byte reports. Stage 6 recorded correlated replies and owner-observed colors, followed by natural restoration of the earlier effect. Stage 7 qualified the bounded operation in the installed Session 0 task. These observations do not establish sustained color, configuration readback, native static RGB, or hardware persistence. See the [capability record](mancer-ghoul-mk2-capability-validation.md).

The existing exact-revision public captures contain 18 candidate effect configurations, four brightness-related values, and five Cloud speed-related values. They also show configuration transactions that may alter persistent settings. The meanings of the complete configuration structure, readback, and safe restoration remain unknown. Generic EVision implementations are supporting research rather than qualification for this revision. See the [feasibility record](mancer-ghoul-mk2-feasibility.md).

The installed GHOUL application imports `HidD_SetOutputReport`, `ReadFile`, `WriteFile`, and Windows HID enumeration functions. A targeted Ghidra pass located a direct caller of `HidD_SetOutputReport` and separate callers of `ReadFile` and `WriteFile`. The decompiled direct caller uses 17-byte reports, so it is not evidence of the registered keyboard's 64-byte vendor protocol. Full automatic analysis reached its 180-second limit and emitted disassembly errors, so its output is partial. These findings do not establish whether a device-specific readback protocol exists or whether a configuration write is volatile.

## Capture preparation

The official Ghidra 12.2 distribution was installed under the user's local tools directory after its published SHA-256 was verified. The installed Microsoft JDK 25 supplies its runtime. Microsoft Sysinternals Strings was downloaded and its executable signature validated. The owner installed the signed official USBPcap distribution and restarted Windows. After an authorized Microsoft Visual C++ runtime update, the official Wireshark package installed successfully. TShark sees the USBPcap interface after the capture utility was placed in the current user's extcap directory.

The driver is running, its control device opens, and the command-line utility emits a capture header through a pipe. The registered keyboard's current capture address was uniquely associated with its Plug and Play descendant topology in memory. An external capture filter selects that address and retains only the expected vendor control reports and vendor interrupt reports. A synthetic test accepted the two expected report directions while discarding a keyboard input and a second device. An idle probe completed with zero vendor reports.

## Manufacturer startup capture

With the owner reporting a blue Corrugated baseline and normal typing, the owner opened GHOUL during a 45-second capture without selecting an effect. The owner reported that Corrugated and the visible lighting remained unchanged. A separate typing observation after opening was not reported.

The capture recorded one correlated request and response each for command `0x01`, `0x03` and `0x02`, ten for `0x07`, four for `0x1b`, and two for `0x05`. The `0x05` requests had lengths 1 and 34 at offset zero. Their relationship to actual device configuration requires further verification. The application then transmitted 7,042 `0x12` reports with 7,042 corresponding captured input reports. There were 1,006 frame starts over roughly 29 seconds, with a mean start interval of 29 ms and a range of 15–109 ms. The captured `0x12` outputs passed the existing checksum calculation, and the first payload slice varied across 428 patterns. These are observations of manufacturer traffic; no claim about long-term operation, configuration persistence, or physical color readback follows from them. The proprietary software remained outside the repository, and the filtered report capture remains in the local analysis workspace.

The startup capture and one manufacturer `Normal` selection capture were completed after USBPcap became available. The planned batch for all 18 effects and their parameter changes was not sent: those UI actions issue a `0x06` configuration write, and persistence plus safe restoration remain unresolved. Repeating the write would be outside the safe qualification boundary. The installed utility and captures remain outside the repository; no raw proprietary data was added to Git.

## Normal selection and restoration

The owner identified `Normal` as the likely static effect and selected it in GHOUL during a separate capture. The application immediately sent `0x01`, one 34-byte `0x06` configuration write at offset zero, and `0x02`. Each received a correlated successful protocol reply. The `0x06` payload differed from the 34-byte `0x05` startup response only at configuration byte 1. The owner reported blue lighting and said the selection takes effect and is saved without an additional confirmation. This observation does not establish the nonvolatile storage behavior or qualify a LumaByte command.

The selection was allowed before its storage behavior was established. The owner subsequently restored Corrugated through GHOUL and reported the original blue lighting and normal typing. The attempted restoration capture contained live `0x12` traffic but did not capture the selection, so restoration is an owner visual and typing observation, without a captured configuration acknowledgement. The owner then closed GHOUL and the process was no longer present.

## Sustained RGB preflight

A separate identity-bound interactive-session qualification runner was prepared for bounded nonblack `0x12` tests. Its initial read-only preflight returned `busy` before any report was submitted because the Stage 7 production helper owned the keyboard subsystem's global mutex. With the owner present, production was stopped and started through the existing management script around each test. After each restart, health was `ok`, both lamps were online, and the registered keyboard was connected.

At a 1,200 ms interval, 12 frames received 84 correlated replies over approximately 13.3 seconds. The owner observed red alternating with the prior blue Corrugated effect. Two 100 ms runs received 595 and 588 correlated replies across 85 and 84 complete frames respectively, each lasting approximately nine seconds. The owner missed the first visual window and requested the second run. During the second run, the owner confirmed steady red, return of blue Corrugated afterward, and normal typing. Both runs stopped before the configured duration with `insufficient-time` because the bounded engine reserves time for another frame. This is short-duration evidence for the tested cadence, not proof of indefinite operation or qualification for production.

The owner then observed an additional nominal one-minute run at the same 100 ms cadence. The runner stopped at approximately 58.9 seconds with `insufficient-time`, after 554 complete frames and 3,878 correlated acknowledgements. The owner confirmed continuous red, return of the blue Corrugated effect, and normal typing. The existing production task was stopped for exclusive device access and started again through the management script. This bounded result does not establish long-duration reliability.

Configuration writes remain disabled until the relevant command, exact revision, affected fields, persistence, and safe restoration have been established. Do not retry uncertain delivery. Record subsequent qualification results here without altering the Stage 0–7 evidence.

## Phase 8.2 implementation record

### Static manufacturer software findings

The official GHOUL application was located by its uninstall registry entry and Start Menu shortcuts. Read-only inspection of its installed `DefaultData/default_light.json`, `DefaultData/Keyboard.json`, and `Skin/lan_en.xml` confirms a shared UI resource table with 18 visible candidate lighting entries and English labels. These application resources are generic and do not identify the attached Ghoul MK2 revision `0103` as the target profile. They establish UI labels and candidate values, not device support or protocol mappings.

| Candidate value | Installed GHOUL label | Qualification |
| ---: | --- | --- |
| 1 | Corrugated | Static UI label only |
| 2 | Cloud | Static UI label only |
| 3 | Serpentine | Static UI label only |
| 4 | Spectrum | Static UI label only |
| 5 | Breath | Static UI label only |
| 6 | Normal | Static UI label; owner selected once and the software sent `0x06` |
| 7 | Reaction | Static UI label only |
| 8 | Ripples | Static UI label only |
| 9 | Traverse | Static UI label only |
| 10 | Stars | Static UI label only |
| 11 | Flowers | Static UI label only |
| 12 | Roll | Static UI label only |
| 13 | Wave | Static UI label only |
| 14 | Cartoon | Static UI label only |
| 15 | Rain | Static UI label only |
| 16 | Scan | Static UI label only |
| 17 | Surmount | Static UI label only |
| 18 | Speed | Static UI label only |

The values above are the UI table's candidate values, not asserted native HID effect identifiers. A public exact-descriptor capture contains 18 distinct values in one configuration byte, but the local captures do not tie each value to a named effect. The installed `Skin/XML/CustomControlXML/LightControl.xml` contains shared UI controls for brightness and speed sliders (both resource ranges `0–4`), direction checkboxes, palette/RGB inputs, and five custom-mode labels. `Keyboard.json` includes color, selected item, multicolor, speed, and custom light-color fields. These are generic UI/default structures and do not establish the attached revision's accepted parameter ranges or which of the 18 modes supports each control. The public trace's `0x0B` 510-byte transfers are consistent with a custom-color buffer, but per-key layout and targeting remain unverified. Native effect selection, brightness, speed, direction, lighting power, profiles, and per-key/zone control therefore remain disabled in LumaByte.

### Capability classification

| Finding | Classification | Decision |
| --- | --- | --- |
| Revision `0103`, whole-board RGB through command `0x12` as seven 64-byte output reports | Verified | Reused without changing the frame protocol |
| Nonblack byte values `0–255` and the eight Stage 6 visual samples | Verified for the recorded physical session | Keep black unavailable; do not infer color readback |
| 100 ms repeated static red, 554 complete frames and 3,878 correlated replies across approximately 58.9 seconds | Verified by protocol and owner observation | Enable in the development-only `advanced-lighting` mode; reserve longer stability and production-context checks for Phase 8.3 |
| Natural return to blue Corrugated and normal typing after the sustained run | Verified by owner observation | Use graceful handle cleanup and no restoration command |
| `0x05` requests of lengths 1 and 34 in the GHOUL startup capture | Partially verified | Do not expose configuration readback until field semantics and active-state behavior are established |
| `0x06` write after selecting `Normal`, followed by correlated success replies | Partially verified | Record the incident; do not repeat or implement this command |
| The 18 GHOUL UI values and labels | Partially verified as application resources | Do not treat the table as revision-specific effect qualification |
| Native mode IDs, parameter ranges, volatile versus nonvolatile behavior, and safe restoration | Unknown | Keep native effect capabilities false |
| Per-key/zone support and report throughput for spatial effects | Unknown | Do not implement spatial gradient, wave, ripple, or per-key effects |
| Generic EVision mode structures as a match for this keyboard revision | Hypothetical | Research reference only; never use to form a hardware write |
| Further `0x06` captures or persistent setting trials | Blocked by unresolved persistence and safe restoration | No additional configuration writes during Phase 8.2 |

### Implemented software architecture and product behavior

The Stage 8 development profile reuses the verified `0x12` frame path. It schedules one serial whole-board frame per 100 ms slot, uses monotonic elapsed time, skips missed slots rather than sending catch-up bursts, and applies a one-second frame deadline and 200 ms report deadlines. Each report is correlated before the next is sent. Cancellation or replacement finishes the in-flight frame before cleanup; uncertain delivery is reported and is never replayed automatically. A single HID writer remains responsible for discovery, transmission, replacement, and cleanup.

Native static RGB could not be safely qualified. LumaByte therefore implements sustained static color as repeated nonblack RGB frames. It runs until explicit replacement, Stop, disconnect, or graceful backend shutdown. The software renderer also implements Rainbow, Breathing, Pulse, Color Cycle, and Custom Sequence. All use the same measured transport cadence. Brightness is software frame scaling from 1–100 percent and speed is a relative animation rate from 1–10; neither is presented as a hardware control. The renderer keeps every frame nonblack because the device's all-zero behavior is not qualified. Spatial effects are not included because only whole-board addressing is verified.

When advanced lighting is enabled in development, a mixed-group color continues through the normal independent lamp and keyboard execution paths. The keyboard transitions to sustained static frames even when a software effect was selected. The saved selection retains that prior effect for future selection. Lamp RGB, brightness, power, White Mode, and CCT remain on their existing paths, and no keyboard frame scheduler is applied to Wi-Fi lamps. Each member keeps an independent result and physical observation remains unknown unless separately observed.

### Persistence and lifecycle policy

Schema v3 stores each keyboard's selected static/effect configuration, previous software effect, reusable configurations, and favorites. Browser reloads and backend restarts retain this saved state. Startup and reconnection are read-only: they do not replay a saved command. A user can inspect the saved configuration and explicitly apply it. The optional automatic restoration behavior remains disabled and is not exposed because reconnection/startup writes are prohibited by repository safety policy and have not been physically qualified. Hardware persistence is unknown; LumaByte makes no nonvolatile-write or power-loss persistence claim.

Stopping an active software session or closing LumaByte releases the USB operation and relies on the keyboard's observed natural return behavior. Reconnection creates a fresh discovery generation and requires an explicit user action. While a session is active, its software frames continue to override external lighting changes; no vendor software may share HID write ownership. A color replacement is serialized after the current frame and may briefly allow the native effect to reappear while the transport is reopened. Seamless transitions are not claimed.

### Testing and release boundary

Automated coverage includes schema-v2-to-v3 migration and interruption recovery, persisted configurations across store reopen, validated rollback projection and recovery after an interrupted file swap, frame rendering at serial cadence, replacement and cancellation, separate active-session tracking, effect validation, mixed-group outcomes, and passive UI preview plus explicit Apply/Stop behavior. Validation completed in an isolated source copy so the Stage 7 production `dist` was not modified:

- `npm run typecheck`, `npm run lint`, and `npm test` passed; the Vitest suite reported 307 tests passing, and the PoC/API suite reported 90 passing with one Windows-inapplicable test skipped. PowerShell credential and management checks passed, as did the native C++ removal lifecycle and x64 helper package checks.
- `npm run build` passed, including the native helper build. Vite emitted its existing large-chunk advisory (the largest generated JavaScript chunk was about 820 kB); this did not fail the build.
- `npm run test:e2e` passed all 32 Chromium browser tests, including the sustained capability label, responsive keyboard controls, accessibility, and Light Mode checks.
- `git diff --check` passed before the Phase 8.2 commit. Commit and final repository status are included in the delivery report.

### Live software-effect qualification

With production temporarily stopped through the existing management script, the isolated development build ran the real backend on loopback port `4781` with `advanced-lighting`. Read-only preflight confirmed one connected registered keyboard, both lamps online, and one saved mixed group. A 15-second Rainbow operation was submitted through the real `/api/v1/peripherals/:id/lighting` route and cancelled through the normal operation-cancel route. At the seven-second observation point, the active session reported 61 frames and 427 correlated report acknowledgements. Stop removed the active session cleanly and the keyboard remained connected. These acknowledgements prove protocol progress, not physical readback.

The owner visually reported that the Corrugated-like keyboard pattern changed smoothly among colors rather than moving spatially from one end of the board to the other. After Stop, the blue Corrugated effect returned. This is consistent with the verified whole-board RGB address model; per-key travel remains unsupported and unavailable. The owner did not report typing behavior for this 15-second software-effect run. Typing remained normal during the previously documented one-minute sustained static-red run.

The owner-confirmed approximately one-minute static-red test remains the duration qualification: about 58.9 seconds, 554 complete frames, and 3,878 correlated acknowledgements, continuous red, natural return to blue Corrugated, and normal typing. No native effect, native parameter, configuration readback, nonvolatile write, or hardware persistence was qualified. Automatic restart/reconnect restoration remains disabled and unavailable under the read-only lifecycle policy. Longer physical sessions, CPU/memory and USB resource observation, production Session 0 compatibility, and release authorization remain Phase 8.3 work. Neither HID acknowledgement nor a software preview substitutes for visual observation.

### Phase 8.2 closeout

The candidate is ready for consolidated Phase 8.3 validation. It is not deployed. Stage 7's task definition, production data, port `4780` application, lamp functionality, and production capability profile were preserved; after the live test, the existing task was restarted and read-only checks confirmed healthy production, both lamps online, the keyboard connected, and no Stage 8 sustained capability exposed in production.
