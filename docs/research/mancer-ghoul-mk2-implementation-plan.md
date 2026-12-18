# LumaByte Ghoul MK2 RGB integration plan

## 1. Executive summary

Add the Mancer Ghoul MK2 as an independent USB peripheral. Keep Tuya lamp execution and history in `DeviceRuntime`. A small API coordinator lets one saved group command reach both runtimes and report each member’s outcome. **Shared color. Independent effects.** Mixed-group RGB and shared presets never dispatch effect commands.

Start with one explicitly requested, clearly labeled temporary RGB frame. Releasing RGB control as a supported ongoing feature requires physical evidence for sustained visible output, an owner-approved duration, cancellation, and safe restoration. A single-frame pulse remains temporary and does not satisfy that release gate. Use a monotonic operation deadline, qualify the RGB range before exposing it, and require separate physical evidence for repeated transmission. Roll back keyboard functionality by disabling the peripheral subsystem in a v2-capable build so all newer lamp and group data stays available.

## 2. Current repository architecture

| Area | Relevant source and implications |
|---|---|
| Tuya execution | `src/server/device-runtime.ts` owns each lamp client, ordered queue, reconciliation, and command history. It already exposes `submitCollectiveCommand` for group fan-out. The 150 ms interval, 100 outstanding commands per queue, coalescing, read-before-retry, and terminal-only history eviction remain in place. |
| API and contracts | `src/server/api.ts` resolves targets, submits commands, and normalizes results. `src/server/app.ts` applies loopback request guards. `src/shared/contracts.ts` defines lamp-specific state, groups with `deviceIds`, and full-state presets and favorites. `src/shared/aggregate-state.ts` handles lamp aggregation. |
| Persistence | `src/server/state-schema.ts` validates v1 and its references. `src/server/state-store.ts` serializes writes, atomically replaces the primary, and retains a backup. Its current reader treats unknown schemas like other invalid snapshots. The v2 reader needs an explicit incompatible-schema outcome before backup recovery. |
| React | `src/web/App.tsx`, `api.ts`, and `use-lumabyte.ts` handle navigation and revisioned state. `ControlPanel.tsx` currently uses a native color input plus HEX/RGB fields. The keyboard UI will use Ant Design ColorPicker and reuse existing RGB helpers. |
| Windows lifecycle | `src/server/index.ts` composes and shuts down the runtime. `scripts/lumabyte.ps1` owns Password/AtLogon task actions and checks current commands before migration. `README.md` reports completed migration to `main`, while `AGENTS.md` and the Phase 7 record describe migration as pending. Git state cannot establish the live task’s checkout. Stage 7 requires owner-authorized, read-only verification. |

## 3. Confirmed hardware capabilities

The verified Mancer/EVision Ghoul MK2 fingerprint is USB `320F:5078`, revision `0103`, interface `MI_01`, top-level vendor Usage Page `FF1C`, Usage `0092`, report ID `0x04`, and 64-byte Input and Output reports including the report ID. The verified collection declares no Feature report. The authorized interactive test used `HidD_SetOutputReport` with GHOUL closed. All seven reports for one `0x12` frame received correlated status `00` replies. The owner saw `#FE0000` and then saw the original blue `Corrugated` effect return. The duration was unmeasured. [Repository feasibility report](mancer-ghoul-mk2-feasibility.md)

The original GitLab captures were reanalyzed in memory using only vendor Output transfers and corresponding vendor replies. Across all three colors, the 384-byte payload contained 128 three-byte slots with the same 119 active positions and nine zero slots. The final report declared 48 payload bytes and retained eight captured tail bytes covered by the checksum. Each complete frame received seven matching acknowledgements. No active RGB payload contained `0xFF`. The captures show channel order for their primary colors. They do not establish the meaning of unobserved channel values. [Original OpenRGB captures](https://gitlab.com/CalcProgrammer1/OpenRGB/-/issues/4210)

| Capture | Complete frames | Active slot bytes | Median frame duration | Median gap between frame starts |
|---|---:|---|---:|---:|
| Red | 459 | `FE 00 00` | 13.502 ms | 31.111 ms |
| Green | 431 | `00 FE 00` | 13.501 ms | 30.899 ms |
| Blue | 445 | `00 00 FE` | 13.541 ms | 30.993 ms |

Across the three captures, correlated replies took 0.726–2.884 ms and complete acknowledged frames took 11.366–14.627 ms. Frame-start gaps ranged from 14.513 to 44.666 ms. These measurements describe the captured OEM traffic. They establish neither an application timeout nor a required refresh interval. The `DeviceOff` capture contained no vendor Output command on interface 1. [Original OpenRGB captures](https://gitlab.com/CalcProgrammer1/OpenRGB/-/issues/4210)

## 4. Unverified capabilities

The three traces establish RGB byte ordering for the captured primaries. Only red has local visual confirmation. The behavior of `0xFF`, the complete channel range, blended colors, low intensities, all-zero RGB, color readback, display duration, and sustained transmission remain unverified. The traces provide no evidence that `0xFF` is reserved or that firmware scales color intensity linearly.

Persistence, effect selection, brightness, speed, direction, lighting off, per-key mapping, concurrent use with other RGB applications, multi-unit behavior, and production Session 0 access also require qualification. Mancer advertises 18 effects. That supports testing effect selection without establishing the commands, supported settings, or effect names for LumaByte. [Mancer’s product specification](https://mancer.com.br/p/teclado-mecanico-gamer-mancer-ghoul-mk2-rgb-abnt2-switch-huano-marrom-preto-mcr-ghm2-rgb01bw/)

**Historical physical test update (2026-12-17).** An owner-authorized bounded repeated-transmission battery used only #FE0000. Normal completion and cancellation between frames and during a frame passed. Physical disconnect failed to prevent the next scheduled frame from starting; one report then timed out with uncertain delivery. Application shutdown was not tested during that battery. The ongoing RGB release gate remains incomplete, and continuous RGB stays disabled. See the [physical validation record](ghoul-mk2-rgb-validation.md).

**Historical post-fix physical disconnect attempt (2026-12-17).** After rebuilding the reviewed native fix and completing a read-only fingerprint preflight, one new owner-authorized operation used the approved `#FE0000` profile. The owner was instructed to disconnect immediately after the first frame acknowledgement. The operation nevertheless completed both frames, with 14 of 14 acknowledgements, in 1,256.27 ms and stopped at `frame-limit`; the helper reported no disconnect before the second frame. The 3,000 ms deadline was not reached. Test D was not validated and Test E was not run during that attempt. See the [physical validation record](ghoul-mk2-rgb-validation.md).

**Historical owner-coordinated Test D retry (2026-12-17).** The isolated runner paused after its first complete frame and waited for the owner's manual-disconnect confirmation. That bounded wait expired before the response, so the helper did not poll for removal; one frame completed with 7/7 ACKs and no second frame was attempted. The owner later confirmed reconnecting, Corrugated blue restoration, and normal typing; read-only rediscovery found the collection. This confirms post-reconnect behavior but does not verify disconnect detection. The owner subsequently waived Test D; see section 25 for the current disposition.

## 5. Functional requirements

- Automatically discover verified hardware. Allow explicit registration and naming, report connection state and capabilities, and reconnect only to an unambiguously matched registration.
- Provide individual uniform RGB, editable HEX and RGB, favorite colors, RGB presets, and individually configured effects once validated. Keep startup, registration, and reconnect free of lighting commands.
- Support saved groups containing lamps and keyboards. Preserve existing lamp-only groups, selections, All Lights commands, full-state presets, favorites, bookmarks, White Mode, and CCT.
- Use native Windows, portable Node.js 24, npm, strict TypeScript, Fastify, React/Vite, Ant Design, and Ant Design Icons. Defer additional peripherals, per-key patterns, media synchronization, scenes, and automation.

## 6. Individual keyboard control

Add a Peripherals view with registration, rename, model, connection state, capabilities, and last command result. Use an alpha-disabled Ant Design ColorPicker, synchronized six-digit HEX and integer RGB fields, favorite colors, and RGB presets. Editing or selecting a swatch updates the preview. **Apply temporary color** is the action that submits a write. [Ant Design ColorPicker](https://ant.design/components/color-picker/)

Show the requested color, protocol acknowledgement, and observed current color independently. A user can see that the keyboard acknowledged a request while current color remains unknown. Expose effect and effect-specific controls only when verified for that keyboard profile. One keyboard’s command can affect only that keyboard’s queue and settings.

## 7. Mixed group control

A group such as **Gaming Setup** can contain two Tuya lamps and one Ghoul MK2. Store typed member references `{ type: 'lamp' | 'keyboard', id }`, preserving membership order. Resolve and deduplicate members at acceptance, create one operation ID, and record all result slots before dispatch. An unavailable, unsupported, failed, or superseded member does not prevent dispatch to the others. Successful members stay applied. Later group edits do not change the accepted operation’s membership.

For current group color, show **Uniform** only when all applicable members are online and their comparable observed values match. Show **Mixed** when known values differ. Show **Unknown** for incomplete observations, **Unavailable** when all applicable members are offline, and **Not applicable** when no member has applicable RGB. Report unsupported and offline members separately. A keyboard acknowledgement does not supply current-color evidence. Keep lamp power, brightness, White Mode, and CCT on their existing lamp aggregation path.

## 8. Shared color and independent effects

A group RGB command sends the same requested RGB through each compatible member’s existing color semantics. Lamps retain their current power and brightness behavior and Tuya conversion. Keyboards accept only values in their qualified profile. Keep the requested RGB, the encoded device value, and any physical observation distinct. An out-of-profile keyboard reports `unsupported` while other eligible members proceed.

Remove the proposed `min(channel, 254)` conversion. Use identity byte encoding for qualified values and reject values outside the verified profile. A full-byte profile requires Stage 2 evidence. If an endpoint is unqualified or behaves unexpectedly, keep it unavailable and report the limitation. A restricted profile can ship only if the supported range is independently verified and the owner approves that release scope.

RGB favorites and presets store color alone. They can briefly obscure a keyboard’s effect while sending a live override, and they never change its configured effect. End the override by ceasing transmission and releasing the vendor handle. Any future effect command targets one keyboard and settles its temporary RGB operation before effect execution. Group dispatch has no effect-selection action.
## 9. Proposed architecture

```text
React → loopback Fastify
          ├─ existing lamp-only routes → Tuya DeviceRuntime
          └─ peripheral and mixed operations → API coordinator
                  ├─ existing Tuya collective submission for lamp members
                  └─ PeripheralManager → Ghoul MK2 protocol → Windows HID helper
```

Keep the lamp runtime’s client ownership, queue settings, retry and reconciliation behavior, revisioning, and history storage. The coordinator owns only the public record for keyboard and mixed operations. It submits lamp members through `submitCollectiveCommand`, with one runtime command ID for the lamp subset, and submits keyboard members through `PeripheralManager`. A full lamp queue or full lamp history produces a lamp member failure and leaves keyboard dispatch independent. The coordinator has a separate bounded history that protects active records and checks capacity before dispatch.

Add one optional synchronous, read-only result notification at the existing lamp history write point. Publish a detached result after the lamp runtime records it. The coordinator copies matched updates into its operation before runtime history can evict a terminal result. Polling `commandResults()` alone can miss an entry that finishes and is evicted between polls. The notification lets mixed history capture terminal lamp outcomes without moving or duplicating the runtime’s history. Keep it failure-isolated, omit it for existing callers, and ensure it cannot change a runtime record, throw into queue execution, or initiate dispatch. Use the submission return to detect admission and preserve more recent states already seen by the notification.

Suppress coordinator-owned lamp bookkeeping rows in the legacy API projection while the corresponding runtime records remain present. Keep the suppression bookkeeping bounded by the runtime’s retained records, including after the public mixed result is evicted. Leave lamp-only request routing and result shapes intact. Test that observer failures, coalescing across lamp-only and mixed commands, and history pressure preserve the current lamp behavior.

## 10. Windows HID transport recommendation

Use a small source-built Windows x64 helper with inbox SetupAPI and HID APIs. Enumerate and revalidate the exact vendor collection before opening it. Use the proven `HidD_SetOutputReport` path and overlapped `ReadFile` for correlated vendor replies. Build with MSVC and the Windows SDK outside the runtime environment. Package the executable outside the static web root and launch it hidden from portable Node 24 using an absolute path and private inherited pipes. `node-hid` remains a candidate if its packaged API demonstrates equivalent Output transport and bounded behavior. [Microsoft HID collection discovery](https://learn.microsoft.com/en-us/windows-hardware/drivers/hid/finding-and-opening-a-hid-collection), [Microsoft HID Output guidance](https://learn.microsoft.com/en-us/windows-hardware/drivers/hid/sending-hid-reports), [node-hid platform and API documentation](https://github.com/node-hid/node-hid)

Allow one LumaByte writer per keyboard across interactive and background sessions. Use a Windows global mutex scoped to a private collection fingerprint and restricted to the owner and SYSTEM. Qualify operation with other RGB applications closed. Keep standard keyboard input collections outside the helper. Map contention and access failures to normalized availability. [Microsoft kernel object namespaces](https://learn.microsoft.com/en-us/windows/win32/termserv/kernel-object-namespaces)

**Single-frame deadline.** Bound identity preparation separately from frame transmission. After verified handle acquisition, start a monotonic one-second frame deadline before sending the frame to the ready helper. Keep the provisional 200 ms cap per report. For report `i`, set `reportDeadline = min(operationDeadline, now + reportCap)`. This sub-budget includes submission, reply wait, and validation. Recompute the remaining time before each send and wait. Send report `i + 1` only after the matching reply for report `i` validates. Seven full report caps would total 1,400 ms. The one-second frame deadline takes precedence, so later reports can receive less time or never start. Use monotonic clocks in both processes, pass remaining time to the helper, and have the parent enforce its own deadline independently. Bound helper cleanup separately after transmission; cleanup time does not consume the frame budget or change validated acknowledgements. These values are failure ceilings for qualification, with no promise about visual duration. [Node.js monotonic performance timer](https://nodejs.org/docs/latest-v24.x/api/perf_hooks.html#performancenow)

**Abort and recovery.** Stop issuing reports on timeout, disconnect, invalid reply, or cancellation. Cancel pending reads and close the vendor handle. The parent can terminate its own helper if the synchronous Output call stalls. Keep the device unavailable until the old helper and handle are gone. Cancellation can race delivery, so mark an interrupted frame as uncertain, invalidate its connection generation, and require a new explicit request. Never retry or resume a partially delivered frame. [Microsoft `HidD_SetOutputReport`](https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/hidsdi/nf-hidsdi-hidd_setoutputreport), [Microsoft I/O cancellation](https://learn.microsoft.com/en-us/windows/win32/fileio/canceling-pending-i-o-operations)

**Bounded continuous transmission (internal Stage 2 extension).** `PeripheralManager` now has an internal continuous sender, but the capability profile remains disabled and no production manager supplies its configuration. Requests fail safely when configuration is absent. The required configuration has no defaults and must explicitly provide a maximum operation duration, a hard maximum frame count, and a scheduling interval; runtime validation rejects nonpositive, fractional, unsafe, or timer-out-of-range values. The only accepted color remains `#FE0000`.

The sender prepares the existing transport once per operation, keeps one seven-report frame in flight, validates every existing acknowledgement, and closes the helper once after transmission stops. Every frame retains the existing 200 ms report ceiling and one-second frame deadline. A new frame starts only when a full one-second frame budget remains; scheduling uses the actual previous frame start and skips missed intervals. It never sends catch-up, resumes a partial frame, or retries uncertain delivery. The configured duration bounds preparation, scheduling, and report transmission; helper cleanup uses its own bounded window and is reported separately in the operation timestamps and elapsed durations. Cancellation, disconnect, and shutdown stop future frames and abort as needed. Restoration remains natural and unverified; no effect-selection command is issued.

This implementation does not satisfy the continuous-RGB physical gate. Before any physical repeated-transmission test, obtain separate owner authorization and record the owner-agreed maximum duration, frame-count limit, and scheduling interval. Demonstrate sustained visible red, normal completion, cancellation between frames and during report transmission, disconnect, shutdown, automatic return of the original effect, and normal typing. Production enablement still requires the Stage 7 production-context gate.

## 11. Session 0 validation strategy

Use a separate owner-approved native Windows validation environment for the Stage 1 production-build test. Use `scripts/lumabyte.ps1` and the same limited Password/AtLogon configuration as production. Verify Session ID `0`, the expected account/profile, helper launch, exact collection match, and successful open/close with zero HID reports. Test denied access, a missing or busy keyboard, and normal typing. [Microsoft Task Scheduler logon types](https://learn.microsoft.com/en-us/windows/win32/taskschd/principal-logontype)

In Stage 7, confirm the actual production checkout and existing task configuration read-only before scheduling qualification. Record the scheduler-owned `127.0.0.1:4780` listener, Session 0, HTTP/storage health, known lamp state, and successful vendor handle access. Any keyboard write belongs to a separately approved test after that preflight. A failure in Session 0 keeps production keyboard control disabled. Preserve Password/AtLogon and the same DPAPI profile. Use contemporaneous evidence because the recorded Task Scheduler Operational history is unavailable.

## 12. Backend API and contracts

- Extend `GET /api/v1/state` with normalized peripherals, opaque registration candidates, RGB presets, and `peripheralCommands` for keyboard and mixed operation results. Keep legacy `commands` for legacy requests. Include peripheral changes in the existing `(bootId, revision)` state flow. Keep Tuya health counts and lamp projections compatible.
- Add `POST /api/v1/peripherals` and `PATCH`/`DELETE` `/api/v1/peripherals/:id` for registration, rename, and removal. Revalidate candidate generation, fingerprint, and uniqueness during registration. Removal updates stored references without sending a device command.
- Extend `POST /api/v1/commands` with a keyboard target and an RGB-preset action. Keep the existing `color` action for saved group RGB and individual keyboard RGB. Use RGB-only CRUD under `/api/v1/rgb-presets`. Legacy full-state presets retain lamp behavior. A keyboard in a mixed group reports `unsupported` for a full-state preset, power, mode, CCT, or other action outside its capabilities. Return HTTP `202` and one public operation ID for accepted commands.
- Accept typed `members` for group writes and preserve legacy `deviceIds` for lamp-only requests. In mixed responses, `deviceIds` is the lamp projection and `members` contains the complete membership. Reject a legacy membership edit that would discard a keyboard. Allow name-only edits.
- Use `requested` and `pending` for active results, with `transmitting` as keyboard progress. `acknowledged` means all required keyboard replies were validated. Existing lamp `confirmed` keeps its matching read/event meaning. A fully successful mixed operation containing keyboard acknowledgements reports `acknowledged`. Differing terminal success and failure outcomes report `partial`. Keep physical observation separate. Update the PowerShell idleness check to validate both histories, including active mixed commands and terminal acknowledgements. Keep it compatible with legacy servers that only expose `commands`.

## 13. Storage and migration strategy

Use one v2 snapshot in the existing mode-specific Local AppData store. Convert v1 lamp `deviceIds` to typed lamp members in place, preserving group IDs, names, group order, and member order. Preserve lamp registrations, LAN settings, preferences, full-state presets, favorites, public IDs, and revisions. Initialize keyboard registrations and RGB assets empty. Keep DPAPI credential files outside this process. Persist private keyed identity fingerprints instead of USB paths or raw identifiers. Changed or ambiguous identity requires explicit rebinding.

Treat migration as a storage transaction before the first v2 mutation. Validate the v1 source, write and verify a protected v1 checkpoint, then atomically publish its equivalent v2 backup before replacing the primary with the same validated v2 state. The conversion keeps the revision. Subsequent application mutations increment it through the existing single-writer path. A restart between v2 backup and primary publication can complete migration only when the valid v1 primary converts to the same v2 backup. A v2 primary bypasses conversion. An unexplained version or revision mismatch stops automatic writes and preserves the files.

Classify each primary and backup as missing, corrupt, supported, or unsupported newer schema before attempting recovery or rotation. An unsupported newer schema blocks automatic writes and remains byte-for-byte intact. A corrupt primary may recover from a valid v2 backup and must surface recovered status. If only the archived v1 checkpoint is available after migration, preserve it for owner-directed recovery without restoring it automatically. A missing backup with a valid primary permits operation and is repaired by the next successful atomic write. If no valid live copy remains for an existing installation, report storage unavailable and preserve the artifacts. Ordinary backup recovery can recover only the last valid backup revision. It is separate from feature rollback.

**Feature rollback uses the current v2-capable build with HID disabled.** Keep the JSON v2 reader and writer active, allow lamp controls and edits, and retain keyboard registrations, mixed memberships, RGB assets, and all newer lamp changes. Existing mixed groups continue to accept lamp actions with keyboard members reported unavailable. Re-enabling HID recovers those registrations and groups without replaying commands. Keep a verified v2-capable release build available. An older v1 binary is outside the live-data rollback path and may be used only with isolated compatible data.

## 14. Frontend UX

Use Light Mode exclusively through the application’s Ant Design `ConfigProvider`, `theme.defaultAlgorithm`, and centralized tokens. Dark Mode and theme switching are prohibited. Reuse the last correct pre-Stage 4 appearance at `30327ce` and preserve the current component styling, typography, borders, spacing, logo, favicon, browser title, discovery panel, scrollbar layout, responsive behavior, and lamp workflows. This current Light Mode requirement supersedes the earlier Dark Mode wording in this plan. [LumaByte design system](../design-system.md) · [Ant Design theme customization](https://ant.design/docs/react/customize-theme/)

Place the new peripheral and mixed-group workflows within the existing navigation, card, control column, and drawer patterns. Reuse Ant Design components, design tokens, and Ant Design Icons. Show connection status, temporary color activity, command results, and partial failure with text labels. Provide direct access to verified per-keyboard effects from group member rows. Verify keyboard operation, focus restoration, reduced motion, accessible announcements, contrast, mobile layouts, and 200% zoom.

## 15. Eight-stage implementation roadmap

All stages require the common commit gate in section 23. Each Definition of Done adds stage-specific evidence.

### Stage 0 — Scope and architecture approval

- **Owner approval.** The project owner approved the Mancer Ghoul MK2 expansion, the dedicated USB HID subsystem, mixed groups, shared RGB, independent keyboard effects, and all eight stages. The approved plan retains the narrow runtime result notification, v2 HID-disable rollback, verified-color release policy, and mandatory Session 0 access gate. On 2026-12-17 the owner explicitly established Light Mode as the only appearance and prohibited Dark Mode and theme switching, superseding the earlier Dark Mode wording. Preserve the existing Light Liquid Glass identity and reuse current frontend patterns. Stage-specific owner approval and separate authorization for physical tests remain required.
- **Prior plan commits.** `7701344` introduced the plan. `7f78edb` recorded the RGB and release-gate refinements and was the clean baseline on `research/mancer-ghoul-mk2`.
- **Automated baseline.** With portable Node.js 24.24.0 and npm 11.21.3, `npm run typecheck`, `npm run lint`, and `npm run build` passed. `npm test` passed 85 web tests, 73 backend and CLI tests, and both PowerShell suites. `npm run test:e2e` passed all 23 simulated Chromium scenarios.
- **Status.** Complete with the updates to [repository instructions](../../AGENTS.md), the [consolidated plan](../lumabyte-plan.md), the [design system](../design-system.md), and this plan in the Stage 0 documentation commit. The documents align on the eight-stage roadmap, capability and release gates, and the Tuya/USB boundary. Stage 0 evidence consists of repository inspection, automated checks, and documentation review.
- **Commit message.** `docs: approve Ghoul MK2 integration architecture`

### Stage 1 — USB integration foundation

- **Objective and deliverables.** Discover and open the verified vendor collection, track connection generations, and isolate helper failure from the lamp service. Existing files include `src/server/index.ts`, `src/server/runtime-config.ts`, and the npm build configuration. Proposed new files include `src/server/peripherals/peripheral-manager.ts`, `src/server/peripherals/windows-hid-transport.ts`, and `native/ghoul-hid/main.cpp`.
- **Dependencies and risks.** Stage 0, the Windows toolchain, portable Node 24, and a separately authorized validation environment. Main risks are revision mismatch, cross-session access, device ownership, and blocked native I/O.
- **Automated tests.** Mock unsupported hardware, ambiguous matches, plug/unplug, reconnect, busy handles, helper crashes, and zero startup/reconnect writes.
- **Physical tests.** Physically verify the production build can open and close the handle in Session 0 without reports or typing interference.
- **Acceptance criteria and Definition of Done.** Retain passing helper packaging and identity tests plus the authorized Session 0 metadata and access result. Desktop access alone cannot pass this stage.
- **Proposed commit.** `feat(keyboard): add Ghoul MK2 USB discovery`

### Stage 2 — Keyboard RGB engine

- **Objective and deliverables.** Implement explicit one-frame RGB over the dedicated keyboard queue. Use the reviewed active-slot mask, seven sequential reports, captured final padding, and checksum over report bytes 3–63. Correlate report ID, command, checksum, length, offset, and status. Existing foundation files are the Stage 1 manager and transport. Proposed new files are `src/server/peripherals/ghoul-mk2-protocol.ts` and `tests/ghoul-mk2-protocol.test.ts`.
- **Dependencies and risks.** Stage 1 and the reviewed capture evidence. Ambiguous replies, uncertain delivery, unqualified byte values, and unknown display duration restrict what can ship.
- **Automated tests.** Check frame reconstruction, correlation, deadlines under simulated clock changes, late replies, disconnect, supersession, helper watchdog, shutdown, and zero automatic retries.
- **Physical tests.** Run the separately authorized color and timing matrix in section 19.
- **Acceptance criteria and Definition of Done.** Require seven matching replies and owner visual evidence for the supported representative colors. Releasing RGB control as a supported ongoing feature also requires physical evidence of continuous visible RGB for an owner-approved duration, successful duration expiry and cancellation, and safe restoration after normal completion, cancellation, disconnect, and shutdown. Record endpoint exclusions, provisional deadlines, measured results, and the approved release scope. If the continuous-operation gate is unproven, expose only clearly labeled temporary behavior and keep the continuous-control release gate open.
- **Bounded continuous extension implementation (2026-12-17).** An internal `PeripheralManager` operation accepts only `#FE0000` and requires validated explicit duration, frame-count, and interval configuration. It reuses one helper session across sequential frames, preserves single-frame deadlines and report validation, skips missed intervals, and reports transmission and cleanup timing separately. No public API, frontend control, or production configuration enables it. No physical HID write was made for this extension. Physical duration, cadence, cancellation recovery, restoration, and production release gates remain open.
- **Disconnect-detection corrective implementation (2026-12-17).** Code inspection and a deterministic native reproduction confirmed that consuming the removal flag in `pollConnected()` could lose a notification delivered during polling, and the report path had no synchronized removal gate before `HidD_SetOutputReport`. The helper now uses a sticky atomic lifecycle per handle, exact device-instance notification context, polling checks around descriptor and collection validation, and an atomic report-submission boundary. Removal winning the boundary prevents the report and returns a definite pre-submission disconnect; an already in-flight report may remain uncertain. Registration and cleanup failures fail closed, and reopening requires fresh discovery and matching device identity. The seven native lifecycle tests, 84 focused peripheral tests, full `npm test` suite (227 Vitest tests), typecheck, lint, production build, and native x64 helper build passed. This is a reliability correction, not physical qualification: the owner-authorized post-fix Test D attempt recorded below did not detect removal before the second frame; Test D remains failed, Test E remains pending, Stage 2 remains physically incomplete, and continuous RGB remains disabled.
- **Proposed bounded-continuous extension commit.** `feat(keyboard): add bounded continuous RGB transmission`
- **Proposed commit.** `feat(keyboard): implement Ghoul MK2 RGB engine`

**Historical Stage 2 physical validation status (2026-12-17): incomplete at that time.** This superseded the earlier pre-run note that no physical HID write had been made for the bounded extension. The owner-authorized profile was 3,000 ms maximum duration, 2 frames, 1,200 ms interval, 7 reports per frame, 64-byte reports, 200 ms per-report timeout, and 1,000 ms per-frame deadline, using only #FE0000. Tests A–C passed; disconnect Test D failed after the first report of the second frame timed out with uncertain delivery; shutdown Test E had not yet run. The operation ended at the frame cap before the 3,000 ms duration boundary, so that boundary is unmeasured. See the current disposition in section 25 and the [physical validation record](ghoul-mk2-rgb-validation.md).

**Historical post-fix disposition (2026-12-17): incomplete at that time.** Neither post-fix attempt produced a disconnect result, so Test E was not started during those attempts. The owner confirmed Corrugated blue restoration and normal typing after reconnect, but the disconnect notification path remains physically unverified. See the current disposition in section 25 and the [physical validation record](ghoul-mk2-rgb-validation.md).

### Stage 3 — Backend API and shared contracts

- **Objective and deliverables.** Add normalized peripheral and RGB contracts, typed groups, independent operation results, and v2 storage. Existing files include `src/server/api.ts`, `api-validation.ts`, `device-runtime.ts` at the optional notification boundary, `state-schema.ts`, `state-store.ts`, shared contracts, and `scripts/lumabyte.ps1` for idleness checks. Proposed new files include `src/server/mixed-command-coordinator.ts` and v1/v2 migration fixtures.
- **Dependencies and risks.** Stage 2. Prevent cross-history result loss, shadow result leakage, premature task reconfiguration, schema downgrade, and data loss during migration.
- **Automated tests.** Exercise legacy shapes, all new routes, candidate expiry, capability rejection, independent dispatch, saturation, publication before eviction, observer failure, idleness, and every storage scenario in section 18. No new hardware write is needed.
- **Acceptance criteria and Definition of Done.** Require proof that lamp-only traffic still takes the existing execution path, terminal results survive runtime history eviction for mixed operations, and disable/restore preserves v2 lamp changes. Inspect the runtime diff for the notification-only change.
- **Proposed commit.** `feat(api): add RGB peripheral control contracts`

### Stage 4 — Individual keyboard interface

- **Objective and deliverables.** Add registration, individual color, HEX/RGB inputs, favorite colors, RGB presets, availability, and truthful outcome display. Apply the approved Light Mode only tokens. Existing files include `src/web/App.tsx`, `api.ts`, `use-lumabyte.ts`, and `theme.ts`. Proposed new components are `PeripheralGrid.tsx` and `KeyboardControls.tsx`.
- **Dependencies and risks.** Stage 3 and approved Light Mode tokens. Risks include applying a picker preview implicitly, exposing unqualified controls, and regressing lamp usability or focus.
- **Automated tests.** Exercise picker validation, explicit Apply, unsupported values, unknown observed state, favorites, responsive layouts, keyboard focus, and legacy lamp flows.
- **Physical tests.** Perform a separately authorized one-keyboard browser smoke test.
- **Acceptance criteria and Definition of Done.** Verify one explicit action produces the qualified keyboard request and that acknowledgement and visual observation are distinct. Review Light Mode accessibility and regression evidence.
- **Combined validation attempt (2026-12-17).** Stage 4 remains incomplete. A real keyboard connected in read-only preflight, but an isolated real browser/backend composition exposed no candidate: the application has no concrete keyboard execution port or keyed identity binding connecting `PeripheralManager` to the coordinator. No physical lighting command was sent. Focused fixture, browser, API, typecheck, and lint checks passed. See the [Stage 4 validation record](stage-4-individual-keyboard-control.md).
- **Temporary validation completion (2026-12-18).** The implementation now has a concrete manager adapter and keyed identity binding. After the frame-deadline fix, one real browser `#FE0000` action returned `acknowledged`, requiring seven correlated report acknowledgements; the UI separately displayed that the current keyboard color was unobserved. No owner visual observation is claimed. The Stage 4 browser smoke criterion passed for the qualified temporary action. Continuous RGB and Session 0 release gates remain open. See the [Stage 4 validation record](stage-4-individual-keyboard-control.md).
- **Proposed commit.** `feat(ui): add individual keyboard RGB controls`

### Stage 5 — Mixed group control

- **Objective and deliverables.** Add typed membership editing, shared RGB and RGB presets, independent outcome rows, and mixed state. Existing files include `ManagementDialogs.tsx`, `GroupGrid.tsx`, and the lamp target summary. Proposed new files are `MixedGroupControls.tsx` and `src/shared/mixed-rgb-state.ts`.
- **Dependencies and risks.** Stages 3 and 4. Preserve old lamp-only editors, ordering, and lamp controls while handling unavailable and unsupported mixed members.
- **Automated tests.** Cover membership changes during commands, parallel dispatch, partial failure, supersession, observed-state aggregation, and zero effect-selection dispatch.
- **Physical tests.** With separate authorization, exercise one mixed-group RGB command and one lamp-only CCT action.
- **Acceptance criteria and Definition of Done.** One command ID covers both lamps and the keyboard, independent results are visible, and keyboard effect settings are preserved. Consider shared color control complete only after the Stage 2 continuous-RGB evidence gate passes, including approved duration, cancellation, and safe restoration. Until then, any available group action must be labeled and represented as temporary, not as continuous RGB control. Keep Stage 5 shared-color completion and its commit pending while that gate remains open. Record lamp read/event confirmation and separate keyboard acknowledgement and owner visual observations.
- **Implementation review status (2026-12-17).** Mixed membership editing, color-only group RGB/preset application, independent results, and observed-state aggregation are implemented with fixture-based API, unit, component, and responsive browser coverage. No Stage 5 physical test was performed. The shared-color release gate and Stage 5 completion remain pending the Stage 2 continuous-RGB duration, cancellation, and safe-restoration evidence; no Stage 5 completion commit is authorized while that gate is open. See the [Stage 5 implementation record](stage-5-mixed-group-control.md).
- **Combined validation attempt (2026-12-17).** Temporary mixed RGB and lamp-only CCT validation remain incomplete: the missing keyboard execution adapter and keyed candidate identity prevented creating a group containing the physical keyboard through the application. No physical lighting command was sent. The ongoing RGB release gate remains open; see the [Stage 5 record](stage-5-mixed-group-control.md).
- **Mixed temporary validation (2026-12-18).** The real browser submitted one operation for both registered lamps and the keyboard. The online lamp was confirmed, the second lamp was unavailable, and the keyboard acknowledged all seven reports; the API/UI returned independent outcomes. This validates real mixed dispatch and the partial path, but not a successful response from both lamps. The previous lamp-only CCT confirmation remains recorded and was not repeated. No owner visual observation is claimed. Stage 5 all-member physical validation and the continuous-RGB/Session 0 release gates remain open. See the [Stage 5 record](stage-5-mixed-group-control.md).
- **Completion status (2026-12-18).** The later resolved mixed RGB run in the [Stage 5 record](stage-5-mixed-group-control.md) confirmed both available lamps and seven keyboard report ACKs under one mixed operation. Stage 5 bounded duration, cancellation, no-late-report, natural restoration, and typing criteria also passed. Stage 5 is complete for temporary shared color and mixed dispatch; production keyboard enablement and continuous RGB remain gated on Stage 7 Session 0.
- **Proposed commit.** `feat(groups): support mixed RGB lighting groups`

### Stage 6 — Advanced keyboard controls

- **Objective and deliverables.** Qualify individually addressed effects and, where safe, effect-specific color, brightness, speed, direction, lighting off, and persistence. Extend the existing peripheral protocol, capability contracts, and `KeyboardControls.tsx` only for verified controls. The proposed new file is `docs/research/mancer-ghoul-mk2-capability-validation.md`. Record any per-key findings for future work.
- **Dependencies and risks.** Stage 5 and separate approval for each new write family. Potentially persistent configuration writes require a verified recovery method before testing.
- **Automated tests.** Verify disabled-by-default capabilities, valid ranges, individual targeting, independent keyboard effects, and rejection through group commands or presets.
- **Physical tests.** Physically demonstrate each enabled action and safe restoration on the verified revision. Certifying two physical keyboards requires a test with distinct baselines and a change addressed to one keyboard.
- **Acceptance criteria and Definition of Done.** Every exposed advanced control has explicit hardware evidence. If effect selection cannot be qualified, leave it unavailable and apply the Stage 0 release decision for RGB-only operation.
- **Proposed commit.** `feat(keyboard): add validated lighting effects and controls`
- **Completion (2026-12-18).** Stage 6 follows the Stage 0 RGB-only release decision. The registered revision `0103` is qualified for explicit temporary whole-board RGB with channel values `0–255`, except all-zero black. The eight visually observed samples and protocol/cleanup evidence are in the [capability validation record](mancer-ghoul-mk2-capability-validation.md). Native effects, effect-specific color, brightness, speed, direction, lighting power, persistence, and per-key/zonal RGB remain unavailable because their exact values and safe restoration are not verified. No new configuration-write family was sent. Automated regressions, full suite, responsive UI checks, and the required build/diff checks are recorded in [testing](../testing.md). Stage 5 mixed dispatch and bounded temporary RGB evidence remain intact. Stage 7 has not started; production keyboard enablement and continuous RGB remain blocked by its separate Session 0 gate.

### Stage 7 — Stabilization and release

- **Objective and deliverables.** Validate the packaged build in the actual production context, keyboard-disable recovery, task ownership, lamp regression, and responsive Light Mode visuals. Update `README.md`, `AGENTS.md`, `docs/project-structure.md`, and `docs/testing.md`; add the sanitized [Stage 7 release record](stage-7-release-validation.md).
- **Dependencies and risks.** Stage 6, owner-authorized production access and deployment, and read-only verification of the active checkout. Keep the keyboard subsystem explicitly opt-in through `LUMABYTE_PERIPHERAL_MODE`.
- **Automated tests.** Run `npm test`, `npm run test:e2e`, `npm run typecheck`, `npm run lint`, `npm run build`, and `git diff --check`, including PowerShell credential and management checks, native HID lifecycle and x64 package checks, security, accessibility, and v2 disable/re-enable regression.
- **Physical tests.** Use the actual Password/AtLogon Session 0 task and packaged x64 helper. After an explicit READY and five-second countdown for each visual batch, test the existing bounded RGB profile, cancellation between frames, natural effect restoration, mixed-group outcomes, lamp-only White Mode/CCT restoration, production restart, read-only reconnect, and normal typing. Separate ACKs, lamp state/event confirmations, and owner observations. A three-second result does not imply indefinite RGB support.
- **Acceptance criteria and Definition of Done.** Record Session 0 access, production browser and physical evidence, lamp/task regression, storage recovery, startup/reconnect no-replay, rollback, security, tests, current checkout, and deployed application health. Release only the physically qualified temporary profile; leave unsupported effects and indefinite RGB unavailable. The owner authorized local integration and deployment for this Stage 7 task; pushes remain separate.
- **Completion record (2026-12-18).** Stage 7 is complete. Session 0, production browser, physical keyboard, lamp regression, storage disable/re-enable, cancellation, read-only restart, final `main` build, local integration, and production deployment passed. Implementation commit `7f19bc6bc36b9cb62351a7bc24fd6d5382e29012` is deployed from the existing permanent checkout; final deployment evidence is in the [Stage 7 release record](stage-7-release-validation.md). The separately committed documentation closure contains no application source changes.

## 16. Stage dependencies

Proceed in order from Stage 0 through Stage 7 and obtain the applicable owner authorization before each new stage or hardware write family. Qualify vendor handle access before lighting writes. Qualify RGB range, bounded duration, cancellation, and safe restoration before enabling the temporary operation. Stabilize individual controls before mixed-group UI. Stage 5 shared color is complete within the physically qualified temporary profile; indefinite RGB and unverified effects remain unavailable. Repeat the critical checks on the actual production installation before release.

## 17. Acceptance criteria

- A registered keyboard can apply a qualified temporary color and show accurate connection, acknowledgement, and observed-state information.
- One saved mixed-group operation targets every compatible member independently. The UI shows pending, confirmed, acknowledged, unavailable, unsupported, failed, and superseded outcomes as applicable. A member failure leaves successful members applied.
- Shared RGB and RGB presets preserve each keyboard’s effect configuration. Any qualified effect selector affects only its target keyboard.
- Existing lamp execution, discovery, controls, selections, favorites, presets, White Mode, CCT, and background operation pass regression checks.
- Feature rollback preserves v2 and ongoing lamp operation. Stage 5 shared-color control is complete within its physically qualified, explicitly temporary profile; this does not imply indefinite RGB support. Production release requires Session 0 access, secure packaging, and documented physical qualification in the actual task context.

## 18. Automated testing strategy

Use Vitest for contracts, framing, color validation, aggregation, and migration. Use the existing Node backend suite for API injection, real queue integration with fake clients, observer isolation, history eviction, deadline and cancellation races, and shutdown. Use React Testing Library and Playwright for the Light Mode UI and command feedback. Use the existing PowerShell suites for task ownership, safe migration, idleness, and DPAPI with synthetic credentials.

| Required storage case | Acceptance |
|---|---|
| Interrupted migration or write | Inject failure before and after checkpoint, backup, and primary publication. The next open finds a valid generation or stops safely. Original lamp data and the checkpoint survive. |
| Corrupt primary | Recover a valid v2 backup and report recovery. Preserve the corrupt file and never restore the pre-v2 checkpoint automatically. |
| Missing backup | A valid primary opens and can safely recreate a backup. With no valid live snapshot for an existing installation, storage stays unavailable without creating empty replacement data. |
| Repeated migration | IDs, names, group and member order, membership, presets, favorites, and lamp settings match the original. Reopening an already migrated store does not duplicate entries or run conversion again. |
| Unsupported newer schema | A newer primary or backup blocks automatic recovery and rotation. Verify byte-for-byte preservation and clear health reporting. |
| Rollback after v2 lamp changes | Change a lamp name, group membership, and favorite under v2. Disable HID and restart the v2 build. All changes and the retained keyboard records survive. |
| HID disabled while lamps operate | The helper is never spawned, lamp discovery and commands still work, mixed groups can control lamps, and keyboard members report unavailable. Re-enable without replay. |

## 19. Physical validation strategy

Obtain explicit owner authorization for each physical test and command family. Record the keyboard’s baseline effect, close competing RGB applications, and stop on unexpected behavior or typing interference. Record submitted RGB, encoded bytes, native transport result, correlated acknowledgement, and visual observation in separate fields. Record observed duration and effect restoration without making a colorimetric claim from visual inspection.

| Test | Required evidence |
|---|---|
| Pure red | Reproduce `#FE0000`, then compare `#FF0000`. Record acknowledgement, visible red, unexpected behavior, and baseline restoration. |
| Pure green | Compare `#00FE00` and `#00FF00` to qualify the second channel and its upper endpoint. |
| Pure blue | Compare `#0000FE` and `#0000FF` to qualify the third channel and its upper endpoint. |
| Blended color | Use a nonsymmetric blend such as `#4080C0` to detect channel swapping or truncation. |
| Low intensity | Use a sample such as `#010203` and record whether a change is visible. Wire acceptance alone does not establish visible low-intensity output. |
| Black | Keep keyboard black unsupported unless a separate review and owner-approved trial establish safe semantics and recovery. The nine zero slots and `DeviceOff` trace do not establish that an all-zero frame turns the lights off. |

Start with the smallest matrix above. If the profile is to claim acceptance of every RGB byte value, qualify `0–255` for each channel using documented device evidence or separately authorized bounded stepped trials with a fixed nonzero companion channel. Record the tested combinations. If `255` fails or changes behavior, advertise only the verified range and do not substitute `254`. No test result proves all possible colors look identical across devices.

Measure frame and reply timing on the supported host and in Session 0. Test repeated transmission only after a visible single frame and reliable restoration are established. Before releasing RGB control as an ongoing feature, require a physically validated visible duration, cancellation, disconnect and shutdown handling, and safe restoration after transmission ceases. Require measured cadence and skip missed frames without catch-up. No physical test was performed during this planning review.

The original 2026-12-17 bounded-transmission run is recorded in the [physical validation log](ghoul-mk2-rgb-validation.md). It used only #FE0000. Normal completion and both cancellation scenarios passed; the physical-disconnect scenario failed after a partial report in the next frame timed out. Subsequent shutdown evidence and the waiver are recorded in section 25. The full profile remains unqualified; keep continuous RGB disabled. The Session 0 requirement remains a separate Stage 7 production gate.

The owner-authorized post-fix Test D attempts did not verify disconnection: the first completed two frames before any disconnect result, and the second expired while waiting for the owner before polling for removal. The owner confirmed restoration and normal typing after reconnect. The owner waived Test D; Test E subsequently passed within the restricted scope in section 25. The 3,000 ms duration limit has not been exercised physically. The detailed timings and test-suite outcome are appended to the [physical validation log](ghoul-mk2-rgb-validation.md).

## 20. Security and regression requirements

Preserve loopback-only HTTP at `127.0.0.1`, the existing local request guard, the authorized Ethernet interface for Tuya, Local AppData separation, and DPAPI CurrentUser. Keep Local Keys, credentials, raw HID reports, paths, serials, device identities, and driver errors outside public APIs and logs. Use normalized identifiers and fixed diagnostics.

Keep the in-box HID driver and normal typing path. Leave firewall configuration, physical pairings, firmware, and unrelated port owners alone. Use only the existing local secure password prompt for task actions. Keep migration health checks and device verification read-only. Any later task reconfiguration or physical test needs its own authorization, and recovery must preserve the task definition, application data, and credential material.

## 21. Risks and unresolved decisions

| Risk or decision | Resolution |
|---|---|
| Approved expansion and visual identity | Stage 0 authorizes the Ghoul MK2 expansion. The current owner requirement is exclusive Light Mode; Dark Mode and theme switching are prohibited. |
| Exhaustive RGB appearance | The production capability accepts nonblack channel values `0–255` using verified identity encoding. Physical samples establish endpoints and representative colors, not colorimetric equality for every 24-bit tuple. |
| Indefinite RGB unqualified | Production permits only explicit temporary operations of at most two frames within 3,000 ms. Indefinite RGB is unsupported and is not inferred from bounded physical tests. |
| Effects unqualified | Keep the selector unavailable. The production release supports only explicit temporary RGB within the physically qualified bounded profile; effects and indefinite RGB remain unavailable. |
| Unknown production checkout or HID access | Stage 7 records the task-owned production checkout, Password/AtLogon Session 0, loopback listener, protected storage, vendor HID access, and final deployment status in the release record. Do not weaken task identity or device access controls. |
| Newer or unrecoverable storage | Preserve all snapshots and stop automatic writes. Use the current-format reader and HID disable switch for feature rollback. |

## 22. Complexity estimates

| Stage | Engineer days |
|---|---:|
| 0 | 1–2 |
| 1 | 2–4 |
| 2 | 3–5 |
| 3 | 3–5 |
| 4 | 2–4 |
| 5 | 3–5 |
| 6 | 2–6 |
| 7 | 2–4 |
| **Total** | **18–35** |

The estimate excludes owner approval time and hardware availability. If Session 0 cannot safely open the vendor collection, production enablement is blocked. Additional effect or intensity research may exceed the Stage 6 estimate and remains capability-gated.

## 23. Git commit strategy

Use exactly one validated implementation commit per completed stage on the approved existing branch, with the messages in section 15. Stage 0 requires explicit owner approval before its commit. For every stage, run `npm run typecheck`, `npm run lint`, the stage tests and relevant regressions, `git diff --check`, and `git diff --cached --check`. Inspect the entire staged diff and attach the stage’s acceptance evidence. Fix failures before committing. Stage 7 also requires `npm test`, `npm run build`, `npm run test:e2e`, and the packaged native helper checks. Because production deployment follows the Stage 7 implementation commit, record its result in a separate documentation-only closure commit after verification; do not change application source in that closure.

Review and approve each completed stage before proceeding. Keep changes within their stage and preserve the rollback path for earlier completed work. A commit provides no authorization to merge into `main` or push to GitHub.

## 24. Final recommended implementation order

After Stage 0 and separate owner authorization, prove vendor HID access in Session 0, then qualify a bounded single frame and its RGB range. Add the peripheral API and v2 migration with the existing lamp runtime preserved. Deliver individual controls using the existing Light Mode identity, then shared color and independent results for mixed groups. Qualify effect controls per keyboard, then complete production, rollback, and regression checks before release.

## 25. Final Stage 2 disposition — 2026-12-17

This is the current Stage 2 disposition; earlier pending and failed snapshots remain historical entries and are not rewritten.

**Stage 2 is closed under the owner-authorized restricted validation scope.** The owner waived physical Test D (`WAIVED_BY_OWNER`); its original physical failure remains in the historical record, and physical disconnect behavior was not revalidated after the native correction. All seven native removal lifecycle regression cases passed, as did the targeted PeripheralManager and Windows HID transport tests for disconnect and no-replay behavior. This administrative closure does not satisfy the ongoing RGB release gate.

The earlier Test E attempt exited on self-`SIGTERM` before the Fastify close hook and manager shutdown ran. Its first Output report was accepted without a manager ACK; delivery remains uncertain, and that attempt was not retried. A later read-only initialization reopened the collection without output.

The subsequent explicitly authorized Test E used IPC, the real `PeripheralManager`, Windows HID transport, and x64 helper in an isolated interactive application composition. After one frame received 7/7 correlated ACKs, IPC invoked the Fastify close hook while the operation waited for the next frame. Shutdown cancelled it, submitted no later report, and completed cleanup in 5.19 ms. A read-only initialization reopened the collection without reports or replay, and the process exited normally. The transport's existing cancellation path force-terminates the helper; it did not substitute for application shutdown. The production server currently does not compose the keyboard manager, so this is not a production service shutdown test.

At the time of the Stage 2 closure, the 3,000 ms physical duration boundary and visual restoration timing remained unmeasured, and no owner visual or typing observation was reported for Test E. A later Stage 5 physical qualification exercised the bounded duration and cancellation scenarios with owner-observed restoration and typing; see the [Stage 5 implementation record](stage-5-mixed-group-control.md) and [physical validation addendum](ghoul-mk2-rgb-validation.md). The Stage 2 restricted closure remains unchanged: Test D is waived and not passed, and Test E is not repeated. Keep continuous RGB disabled in production and the separate Session 0 vendor HID requirement assigned to Stage 7.
