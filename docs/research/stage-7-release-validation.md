# Stage 7 production release validation

## Status

Stage 7 is complete. Production preflight, implementation, regression suites, real production browser validation, Session 0 physical qualification, storage recovery, keyboard disable/re-enable, read-only restart, local integration, final `main` build, and production deployment passed. The release implementation commit is `7f19bc6bc36b9cb62351a7bc24fd6d5382e29012`; a documentation-only closure commit records the final deployment checks.

## Production baseline and recovery

The installed LumaByte task was owned by the current Windows account, configured for AtLogon with Password logon, and running in Session 0. Its Node listener owned only `127.0.0.1:4780`; the scheduled task definition, execution identity, and credentials were not changed. Management actions used `scripts/lumabyte.ps1`. The task action remains `scripts/run-server.ts`, which loads the ignored `.env.production` through `scripts/run-server-environment.ts` while preserving inherited environment values.

Preflight found two registered Tuya lamps, one registered Mancer Ghoul MK2 revision `0103`, one active physical Ethernet interface with a current DHCP IPv4 address, and no competing RGB controller process. Lamp communication and discovery used the authorized Ethernet interface. Exact addresses, account details, private identities, HID paths, serials, and task information are omitted.

The actual task-owned x64 Node process launched the packaged x64 `ghoul-hid.exe` in Session 0. The real production composition used the production-scoped DPAPI CurrentUser identity key to match and open the verified vendor collection. Read-only discovery connected the registered keyboard before any lighting write. No raw identity material or DPAPI blob is stored in the repository.

Production storage was schema v2 and needed no migration. Before modifying the local mode setting or production state, a protected external backup captured `state.json`, its validated backup, and `.env.production` under Local AppData. SHA-256 checks passed, and explicit ACLs limited access to the current account and SYSTEM. Credentials and keyboard identity key material were not copied. The backup is a recovery reference; it must not overwrite newer production state.

The keyboard subsystem was disabled and re-enabled through the local production setting and graceful management-script restarts. With `disabled`, the helper stopped and the application stayed healthy. Both lamp registrations and known states, the keyboard registration, groups, favorite, and color-only RGB preset remained. While disabled, the production browser changed one lamp name and restored it without sending a lighting command. Re-enabling in `read-only` restored keyboard discovery and registration without loss. No restart replayed lamp or keyboard lighting commands.

An actual startup gap was corrected: a Tuya client could connect and report online without an unsolicited Data Point event, leaving normalized state unknown. `DeviceRuntime` now performs a serialized bounded read when first online and after reconnect. Regression coverage confirms reads without writes.

## Production composition and interface

The production server composes `PeripheralManager`, `WindowsHidTransport`, the packaged native x64 helper, `KeyboardExecutionAdapter`, `MixedCommandCoordinator`, and the protected hardware identity binding. The lamp path continues through existing `DeviceRuntime` clients and ordered queues. Keyboard commands use their own transport, queue, results, and identity checks. Mixed commands share a color request while reporting each member independently.

Production modes are explicit:

| `LUMABYTE_PERIPHERAL_MODE` | Behavior |
|---|---|
| `disabled` | Do not start USB discovery or the HID helper; lamp service remains available. |
| `read-only` | Discover/register the verified keyboard; prohibit keyboard lighting writes. |
| `temporary-rgb` | Permit an explicit single-frame temporary RGB request. |
| `qualified-rgb` | Permit the qualified explicit temporary request: at most two frames within 3,000 ms, scheduled 1,200 ms apart and cancellable. |

The checked-in production example defaults to `disabled`. Startup and reconnect remain read-only in every mode. Indefinite RGB, all-zero black, native effects, effect-specific color, brightness, speed, direction, lighting-off, persistent settings, and per-key/zonal control remain unavailable.

The Peripherals page distinguishes disabled, initializing, discovery in progress, no compatible keyboard, discovered, registered/connected, registered/disconnected, HID access unavailable, and hardware communication failure. It uses actionable Light Mode Ant Design feedback rather than an unexplained empty list. A registered keyboard is removed from discovery candidates. Public APIs expose normalized contracts and fixed diagnostics only.

## Real production browser validation

Validation used the real headed browser, production backend, and `http://127.0.0.1:4780`; no mocked API or simulated device substituted for production acceptance.

During non-writing preparation, the browser discovered and registered the physical keyboard through the normal Peripherals page and showed it connected. The ColorPicker preview, HEX input, and integer RGB inputs synchronized in both directions without sending a command. Explicit Apply remained separate from preview. The browser saved `#4080C0` as a color-only preset, marked a lamp as a favorite, and created a group with both lamps and the keyboard. The color preset was then applied through the mixed group. No favorite or preset is replayed at startup.

Both lamps remained online. The mixed result reported each lamp independently and the keyboard separately; the keyboard's color observation remained `unknown`, because protocol ACKs are not color readback. Both lamps returned to their original powered red color state. A lamp-only White Mode/CCT sequence affected only the selected lamp and restored it to red; the other lamp stayed red. The keyboard retained its independent blue `Corrugated` effect.

The real production interface was also used for individual Apply, mixed-group Apply, and Cancel. Saved colors, favorites, mixed membership, registration, connected state, and controls were verified in the same production UI. Responsive layout, keyboard accessibility, and exclusive Light Mode passed the automated browser suite.

## Physical qualification in the production task

Each visual batch had a separate explicit owner `READY` followed immediately by a five-second countdown. The actual Password/AtLogon Session 0 task, packaged x64 helper, registered revision `0103`, and existing bounded profile were used. No uncertain frame was retried. Lamp state confirmation, HID ACKs, and owner observations are recorded separately.

| Operation | Production protocol/backend evidence | Owner observation and typing | Restoration |
|---|---|---|---|
| Individual keyboard Apply, `#FFFFFF` | 14/14 correlated report ACKs; two complete frames; within the 3,000 ms/two-frame profile | White appeared; typing remained normal | Blue `Corrugated` returned naturally |
| Mixed saved color, `#4080C0` | Both lamp members confirmed through the existing runtime; keyboard acknowledged 14/14 reports across two frames | Both lamps and keyboard showed `#4080C0`; typing remained normal | Lamps returned to their original red state; keyboard returned naturally to blue `Corrugated` |
| Between-frame cancellation, `#FF0000` | Cancel returned HTTP 200 after the first complete frame; terminal status `cancelled`, 7/7 ACKs, one frame; no later reports in a 1,500 ms observation window | Brief red; typing remained normal | Blue `Corrugated` returned naturally |
| Lamp-only White Mode/CCT | Selected-lamp White Mode at relative CCT 750/1000 and restoration to color mode/red were confirmed by the production runtime | Selected lamp appeared white/cool then red; the other lamp stayed red | Both lamps remained online and red; keyboard was untouched |
| Graceful production restart in `read-only` | Task and loopback listener returned healthy; two lamp states and keyboard registration/connection remained; no lighting command was issued or replayed | Blue `Corrugated` and red lamps stayed; typing remained normal | Original visible states remained |

The final cancellation test exercised the real production Cancel control. A production-composition defect had initially dropped the progress callback, operation ID, and abort signal, so the interface could not cancel between frames. The adapter binding now forwards all three through `MixedCommandCoordinator`; a regression verifies prompt propagation and cancellation. The final production operation stopped at exactly one acknowledged frame with no late output.

These checks qualify only explicit temporary, whole-board, nonblack RGB within the bounded two-frame/3,000 ms profile. They do not establish indefinite RGB support. Test D remains `WAIVED_BY_OWNER`; its historical disconnect failure is unchanged. Test E's restricted historical closure is unchanged. Neither was repeated. No multi-keyboard targeting claim is made.

## Automated, packaging, and security evidence

The full Stage 7 run passed `npm test`: 282 Vitest tests across 33 files, including the backend regressions; the separate backend PoC suite passed 89 tests with one platform-inapplicable skip. PowerShell credential protection, task-safe management checks, native HID removal lifecycle, and native x64 packaging passed. `npm run test:e2e` passed all 31 Chromium tests. `npm run typecheck`, `npm run lint`, `npm run build`, and `git diff --check` passed.

The production package contains the x64 helper outside the static web root. The actual task launched it in Session 0 and opened the verified vendor collection. Production HTTP stayed loopback-only, Tuya stayed on the authorized Ethernet interface, DPAPI remained scoped to the production CurrentUser profile, and the existing local request guard remained enabled. No firewall or ACL was weakened, and the task definition was not modified. API results and logs use sanitized errors and do not include credentials, private identities, raw reports, HID paths, or driver errors.

The main web bundle is 817.76 kB minified (261.48 kB gzip), above Vite's 500 kB advisory. Existing major workflows are lazy-loaded; no unrelated refactor was justified.

## Rollback and recovery

If keyboard qualification or a later keyboard operation fails, set `LUMABYTE_PERIPHERAL_MODE=disabled` in the ignored local `.env.production`, then use `scripts/lumabyte.ps1 -Action Restart`. This stops the HID subsystem while retaining the v2 store and existing lamp runtime. Use `read-only` for discovery without keyboard lighting writes. Re-enabling `qualified-rgb` does not erase registrations, groups, favorites, presets, or lamp settings.

Do not restore the prequalification database snapshot over newer production data. Prefer disabling the subsystem and retaining the current v2 store. The external protected snapshot is available for validated file-level recovery only. Do not alter the scheduled task, account, firewall, device binding, Local Keys, or DPAPI credentials as a rollback step. Future task migration remains a local owner action through `Reconfigure`.

## Integration and deployment

The validated implementation commit `7f19bc6bc36b9cb62351a7bc24fd6d5382e29012` was fast-forwarded from `research/mancer-ghoul-mk2` to `main` without rewriting history. The production build was generated from that `main` commit and launched through the existing task manager. The documentation closure is a direct descendant on `main`; no application source changed after the deployed build.

Final deployment verification:

- Production checkout: the existing repository checkout on branch `main`; the installed task definition and credentials were unchanged.
- Scheduled task: owned, Running, AtLogon/Password, Session 0, and owner of the only listener on `127.0.0.1:4780`.
- Health and devices: health `ok`; both Tuya lamps online with known state, powered in color mode at `#FF0000`; registered Mancer Ghoul MK2 revision `0103` connected. The x64 native helper was alive in Session 0.
- Keyboard mode: local ignored `.env.production` is set to `qualified-rgb`. The backend reports the registered keyboard connected, explicit writes enabled, and bounded RGB enabled.
- Persisted configuration: two lamps, one keyboard, two groups, one full-state lamp preset, one color-only RGB preset, and one favorite remained after the final restart. The final real-browser read verified the keyboard controls, saved color, mixed group, and Favorites view. It issued zero mutating requests.
- Competing processes: no development listener on port `4781` and no GHOUL, OpenRGB, or SignalRGB process remained. Only the production application listener was present on its configured application port.
- URL: `http://127.0.0.1:4780`.

The release commit and this documentation closure are committed locally. No remote push was performed.
