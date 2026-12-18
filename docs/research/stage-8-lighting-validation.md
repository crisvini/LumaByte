# Stage 8 lighting investigation

## Current status

Phase 8.2 is in progress. Sustained RGB and native configuration commands are not yet qualified. The deployed Stage 7 capability remains the bounded temporary, nonblack whole-board RGB operation described in the [Stage 7 release record](stage-7-release-validation.md). No Stage 8 lighting command, capture, physical observation, or production deployment is recorded here.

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

Prepare the two capture batches described in the approved Stage 8 plan after USBPcap is available. First capture startup, idle, native static candidates and readback behavior, preserving the owner's baseline. Then capture the 18 effect selections and representative parameter changes. Exclude keyboard input, retain raw captures outside the repository, and derive sanitized protocol fixtures only after identifying the target vendor reports. Capture evidence and correlated acknowledgements do not substitute for owner-observed behavior.

## Normal selection and restoration

The owner identified `Normal` as the likely static effect and selected it in GHOUL during a separate capture. The application immediately sent `0x01`, one 34-byte `0x06` configuration write at offset zero, and `0x02`. Each received a correlated successful protocol reply. The `0x06` payload differed from the 34-byte `0x05` startup response only at configuration byte 1. The owner reported blue lighting and said the selection takes effect and is saved without an additional confirmation. This observation does not establish the nonvolatile storage behavior or qualify a LumaByte command.

The selection was allowed before its storage behavior was established. The owner subsequently restored Corrugated through GHOUL and reported the original blue lighting and normal typing. The attempted restoration capture contained live `0x12` traffic but did not capture the selection, so restoration is an owner visual and typing observation, without a captured configuration acknowledgement. The owner then closed GHOUL and the process was no longer present.

## Sustained RGB preflight

A separate identity-bound interactive-session qualification runner was prepared for bounded nonblack `0x12` tests. Its initial read-only preflight returned `busy` before any report was submitted because the Stage 7 production helper owned the keyboard subsystem's global mutex. With the owner present, production was stopped and started through the existing management script around each test. After each restart, health was `ok`, both lamps were online, and the registered keyboard was connected.

At a 1,200 ms interval, 12 frames received 84 correlated replies over approximately 13.3 seconds. The owner observed red alternating with the prior blue Corrugated effect. Two 100 ms runs received 595 and 588 correlated replies across 85 and 84 complete frames respectively, each lasting approximately nine seconds. The owner missed the first visual window and requested the second run. During the second run, the owner confirmed steady red, return of blue Corrugated afterward, and normal typing. Both runs stopped before the configured duration with `insufficient-time` because the bounded engine reserves time for another frame. This is short-duration evidence for the tested cadence, not proof of indefinite operation or qualification for production.

The owner then observed an additional nominal one-minute run at the same 100 ms cadence. The runner stopped at approximately 58.9 seconds with `insufficient-time`, after 554 complete frames and 3,878 correlated acknowledgements. The owner confirmed continuous red, return of the blue Corrugated effect, and normal typing. The existing production task was stopped for exclusive device access and started again through the management script. This bounded result does not establish long-duration reliability.

Configuration writes remain disabled until the relevant command, exact revision, affected fields, persistence, and safe restoration have been established. Do not retry uncertain delivery. Record subsequent qualification results here without altering the Stage 0–7 evidence.
