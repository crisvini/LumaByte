# Stage 8 release validation

**Date:** 2026-12-19
**Repository branch:** `main`
**Starting commit:** `2a07fbfba7e72a6d37458afb5c2a6ad19dbe46bd` (`feat: add sustained keyboard RGB lighting effects`)
**Deployment:** Stage 8 candidate deployed through the existing production checkout and Password/AtLogon task.
**Release acceptance:** Deployed, but not fully accepted; owner visual/typing observations during Stage 8 operations and a physical keyboard unplug/reconnect check remain outstanding.

## Capability classification

| Capability | Classification | Supported behavior or release decision |
| --- | --- | --- |
| Registered Ghoul MK2 revision `0103`, whole-board RGB | Verified protocol family | Existing nonblack `0x12` RGB frame, seven correlated 64-byte report acknowledgements per complete frame; per-channel values 0–255, with all-zero black unavailable. |
| Sustained static color | Software-generated | Repeated whole-board RGB frames at the qualified 100 ms scheduling interval until replaced, stopped, disconnected, or backend shutdown. This is not a native static effect. |
| Rainbow, Breathing, Pulse, Color Cycle, Custom Sequence | Software-generated | LumaByte renderer over the same whole-board RGB frames. Custom sequences contain 2–8 colors. No spatial travel or per-key addressing is implied. |
| Brightness and speed | Software parameters | Brightness scales generated RGB frames from 1–100%; speed controls animation rate from 1–10. Neither setting changes a hardware brightness or speed register. |
| Native GHOUL effects | Unsupported/unqualified | No native effect is enabled. The 18 generic GHOUL labels below are application labels, not verified capabilities for this keyboard revision. |
| Hardware brightness, speed, direction, and lighting power | Unsupported/unqualified | No command semantics or safe restoration have been established. |
| Saved lighting configuration | Application persistence, schema v3 | Selected static/effect configuration, previous software effect, reusable lighting configurations, and lighting favorites persist in LumaByte storage. |
| Runtime lighting persistence | Session lifetime only | A software session continues in the running backend. Stop, replacement, disconnect, and graceful shutdown end it. A saved configuration requires an explicit Apply. |
| Startup/reconnect restoration | Unavailable by policy | Startup and reconnect stay read-only and never replay a saved HID command. Automatic restoration remains unavailable. |
| Hardware persistence | Unknown/unavailable | No nonvolatile configuration write was qualified. LumaByte makes no device power-cycle persistence claim. |
| Physical color observation | Separate owner evidence | Stage 8.2 has bounded development-session observations recorded in the investigation. No owner visual or typing observation was reported for the Stage 8 production UI runs or 60-minute soak. |
| Protocol acknowledgement | Measured separately | Correlated report replies establish transport progress, not visible color or physical typing behavior. |

## Native protocol investigation

The focused Phase 8.3 review reused existing exact-revision GHOUL captures and static analysis, including candidate `0x05` readback and `0x06` configuration evidence. No new native configuration write was issued.

The observed `0x05` requests have lengths 1 and 34. The meaning of their fields, their relationship to one another, and whether they describe active or saved configuration remain unknown. In the existing capture of GHOUL's `Normal` selection, GHOUL sent `0x01`, a 34-byte `0x06` configuration payload, and `0x02`; each received a correlated protocol response. Byte 1 differed from the existing 34-byte `0x05` response. The field semantics, persistence behavior, acknowledgement meaning, and safe restoration procedure remain unestablished. The earlier write was not repeated.

All 18 candidate labels remain unqualified: Corrugated, Cloud, Serpentine, Spectrum, Breath, Normal, Reaction, Ripples, Traverse, Stars, Flowers, Roll, Wave, Cartoon, Rain, Scan, Surmount, and Speed. Static UI resources and candidate values do not map these names to verified revision-specific protocol identifiers. No native capability was added. This does not block the software-generated lighting release.

## Production physical and API validation

The owner confirmed the pre-test baseline was the usual blue Corrugated effect and typing worked normally. That baseline is not an observation of the Stage 8 production effects.

The production browser UI and Session 0 helper were used for two distinct sustained static colors and replacement; all five exposed software effects; two- and eight-color custom sequences; representative software brightness and speed; effect replacement; Stop and cancellation; saved configuration reload and explicit reapplication; and a real physical mixed-group request. The keyboard sessions returned correlated report acknowledgements. This is API/protocol evidence only and is not interpreted as a visual result.

Short production UI sessions each ran for approximately six seconds before their counters were read: static red and static color replacement each reported 51 complete frames / 357 acknowledgements; Rainbow 50 / 350; Breathing 51 / 357; Pulse 51 / 357; Color Cycle 51 / 357; two-color and eight-color sequences each 50 / 350; low parameters (25% brightness, speed 1) and high parameters (100%, speed 10) each 51 / 357. Saved configuration reapplication after browser reload and after backend restart also returned acknowledged frames. Stop removed the active session in 116 ms in the short UI batch. A mixed-group keyboard session acknowledged one complete frame (7/7 reports); both lamp outcomes were independently read back and restored. These are software operation and protocol measurements, not observations of light output.

The mixed group returned independent results for its two lamps and keyboard. Subsequent lamp state reads matched each lamp's exact original state after the test. This is device read/event confirmation for the lamps; it is not a new human visual observation. Graceful backend shutdown/restart was exercised while sessions were active. On each start, health and device state recovered, no keyboard lighting session was replayed, saved configuration remained present, and explicit reapplication produced a new acknowledged session.

No physical keyboard unplug/reconnect was performed. The E2E suite's reconnect scenarios use simulated fixtures. The owner did not report Stage 8 visual output or typing behavior at soak checkpoints or during the production UI effect runs. Historical Stage 8.2 owner observations remain limited to the development static-red and short Rainbow sessions documented in [the lighting investigation](stage-8-lighting-validation.md).

## 60-minute production Session 0 soak

The production helper ran two consecutive 30-minute sessions at the existing 100 ms scheduling interval: sustained static red, then the fastest supported custom sequence (two colors, speed 10). The runner monitored progress, sampled the task-owned LumaByte process tree each minute, detected competing listeners/known RGB applications, stopped the final operation, and confirmed session cleanup.

| Measurement | Static, 30 min | Custom sequence, 30 min |
| --- | ---: | ---: |
| Complete whole-board frames | 16,471 | 16,449 |
| Correlated report acknowledgements | 115,297 | 115,143 |
| Reports per frame | 7 | 7 |
| Frame starts / acknowledged frames per second | 9.1496 | 9.1369 |
| Missed scheduling slots | 0 | 0 |
| Maximum frame-start lateness | 23.41 ms | 20.82 ms |
| Mean frame-start interval | 109.29 ms | 109.39 ms |
| Transport errors reported | 0 | 0 |

Combined output was 32,920 complete frames and 230,440 correlated acknowledgements. The approximately 9.14 frame/s throughput includes serial report/ACK transport time; the engine retained the 100 ms target and skipped missed slots rather than overlapping or catching up. No uncertain command replay or uncontrolled retry was observed. Stop returned in 107 ms, the active session disappeared in 105 ms, and the already-connected keyboard state check completed in 265 ms after cleanup. That last measurement did not test unplug/reconnect.

Across 60 resource samples, the LumaByte process tree averaged 4.80% CPU and peaked at 6.21%. Private bytes started at 161,067,008, ended at 166,313,984 (+5,246,976), and peaked at 301,219,840. Aggregate handles changed from 1,138 to 1,139 and peaked at 1,880. Process count stayed at six. The sample script found no competing development listener or known RGB program. These are Windows process-tree metrics, not keyboard firmware measurements.

No visual/typing checkpoint observations were reported during this soak. The measurements establish a successful 60-minute production software transport run; they do not establish what the owner saw or how typing felt during it.

## Automated regression, security, and persistence

On 2026-12-19:

- `npm run typecheck` passed for web, server, and tools TypeScript projects.
- `npm run lint` passed.
- `npm test` passed: 311 Vitest tests; 90 PoC/API tests passed, none failed, and one platform-inapplicable test skipped; PowerShell credential and management tests passed; native C++ lifecycle and x64 helper packaging checks passed.
- `npm run test:e2e` passed all 33 Chromium tests, including passive software-effect previews, responsive controls, accessibility behavior, and Light Mode.
- `npm run build` passed, including the x64 native helper. Vite retained its large-chunk advisory; the main JavaScript chunk is approximately 819.65 kB (261.83 kB gzip).
- Automated lamp regressions continue to cover RGB, brightness, power, White Mode, relative CCT, ordering, independent mixed-member outcomes, and read-only startup/reconnect behavior.

The production store migrated from schema v2 to v3 and retained both lamps, the keyboard registration, groups, lamp presets, RGB presets, keyboard lighting configurations, previous software effects, favorites, preferences, and network settings. Representative v2 fixture tests cover those fields and interrupted migration. Automated recovery tests cover atomic replacement, backup recovery, and the v3-to-v2 compatibility projection while preserving the complete v3 snapshot. The production backup's copied distribution, settings, and state files were hash-verified under an ACL restricted to the current Windows account and SYSTEM. The backup state snapshot predates later user changes and must not overwrite newer production state.

The local request guard, normalized API validation, sanitized errors, DPAPI CurrentUser credential protection, loopback-only listener, separate development/production stores, and no-replay startup/reconnect policies remain in force. No Task Scheduler definition, account/profile, password credential, firewall, or Ethernet binding was changed. Stage 2 Test D remains `WAIVED_BY_OWNER`, with its original disconnect failure preserved; Stage 2 Test E remains historical and was not repeated.

## Production deployment and health

The built candidate is deployed from the existing production checkout. The official manager reports the existing task installed and owned, Password logon, AtLogon trigger, task Running in Session 0, task-owned listener on `127.0.0.1:4780`, and application health `ok`. The API reports two lamps online with known states, one registered keyboard connected, and zero active lighting sessions after restart. The production profile is `advanced-lighting`. No competing development backend or RGB application was observed during the soak.

The predeployment protected backup and software/data rollback steps are recorded in [the Phase 8.3 investigation record](stage-8-lighting-validation.md). Rollback uses the current v3 state projection, restores the prior distribution and bounded `qualified-rgb` settings, and never replaces newer production data with the older backup snapshot. The Password/AtLogon task definition and credentials remain unchanged.

## Final status and remaining limitations

Stage 8 is deployed and production is healthy. Software-generated static RGB and five software effects, their application parameters, saved configurations/favorites, explicit application, mixed-group outcomes, storage migration, and the 60-minute Session 0 software transport run have passed their recorded checks. Both lamps remain online with known state and their existing RGB, brightness, power, White Mode, and CCT paths are covered by regression tests.

Stage 8 is **not declared fully accepted**: no owner visual/typing observations were reported during the production effect run or soak, and physical keyboard unplug/reconnect was not performed. Native effects and hardware parameters remain unsupported. These gaps are recorded rather than inferred from protocol acknowledgements or fixture tests.

The final implementation and documentation commit is on local `main`. No push was performed. Stage 2 waiver/Test E history and Stage 7 release evidence remain unchanged.
