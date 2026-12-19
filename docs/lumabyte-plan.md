# LumaByte — Consolidated Development Plan

*Your lights. Your rules.*

**Reviewed:** December 16, 2026
**Target:** Personal control of Tuya lighting and supported RGB peripherals in a browser on the owner's Windows 11 PC.

## 1. Product and architecture

LumaByte is a local application. In production, one Node.js process serves the React interface and API on loopback at port 4780. The browser runs on the same PC. The backend communicates with the lamps over the local network. Windows Task Scheduler can start the compiled server independently of the browser.

The MVP includes device discovery and manual registration, stable application IDs, names, state and availability, reconnect handling, power, RGB, brightness, native white, relative color temperature, groups, favorites, and presets.

The owner has approved the Mancer Ghoul MK2 as a product expansion under the eight-stage roadmap in section 10. The planned USB HID subsystem adds individual keyboard and mixed-group control while preserving the delivered lamp MVP.

- **Personal use:** HTTP is bound to loopback. Phone access, LAN exposure, external hosting, accounts, sessions, pairing, HTTPS, and certificates are out of scope.
- **Interface.** Light Mode is the exclusive appearance for the product and its expansion. Dark Mode and theme switching are prohibited. The existing LumaByte identity, Ant Design components, and confirmed-state lighting visuals carry across the workspace. Desktop is primary, with support for narrow windows and zoom.
- **Command safety:** Startup and reconnect read state; they never replay earlier commands. Timed-out writes are reconciled by reading before any retry.
- **Networking:** The application uses local LAN communication for device discovery and control. Internet disconnection is not a validation condition.

## 2. Phase 0 — Inventory and credentials

Phase 0 is complete and approved. The two lamps are registered in Smart Life and their model information was supplied by the owner. Full device IDs, local keys, and device-specific identity records remain outside Git. No credential is included in this plan.

Local keys are protected outside the repository with Windows DPAPI CurrentUser under the account that runs the application. PowerShell import and read helpers use masked prompts and do not print key contents. Device identity and configuration stay under the user's Local AppData directory. The LAN application does not use cloud credentials, account credentials, or a cloud SDK.

The portable Node.js installation is Node 24.24.0 with npm 11.21.3 under Local AppData. It is used without changing the global Windows PATH.

## 3. Phase 1 — Physical LAN proof of concept

Phase 1 is complete and approved. The full evidence is in [phase-0-1-progress.md](phase-0-1-progress.md).

The existing PoC retains the interactive CLI, DPAPI helpers, interface-bound discovery, network checks, two device profiles, Data Point mappings, guarded read/write validation, and restoration logic. Discovery listens on the authorized Ethernet interface, validates the source subnet and device ID, and does not silently accept an unverified LAN product identifier. The cloud product ID and LAN product key remain distinct fields.

### Proven device capabilities

| Capability | LED BULB W5K | Luminaria A60 |
| --- | --- | --- |
| LAN session and Data Point reads | Confirmed, protocol 3.5 | Confirmed, protocol 3.3 |
| Power | Physically observed and read back | Physically observed and read back |
| RGB | Red, green, and blue observed and read back | Red, green, and blue observed and read back |
| Brightness | Reduced and minimum white brightness observed | Reduced and minimum white brightness observed |
| Native white | Observed and read back | Observed and read back |
| Relative CCT | 0 appeared warm; 1000 appeared cool | 0 appeared warm; 1000 appeared cool |
| Firmware and Kelvin calibration | Unknown | Unknown |

Both lamps were also tested in parallel. A partial-failure test confirmed that one lamp could succeed while the other was unavailable. The initial DP20–24 state was read back after the tests. Firmware and Kelvin calibration remain unknown and do not block the basic proven capabilities. Details, readbacks, and the recovery sequence are recorded in the technical report.

Known DP mapping: DP20 power, DP21 mode, DP22 white brightness, DP23 relative color temperature, and DP24 color data. The two official cloud models differ on other declared DPs, including DP28 access; these declarations are retained in the existing profiles. Scene, music, countdown, and other untested functions are not included in the shared proven capability contract. The DP24 HSV representation follows the Tuya reference and the values were physically exercised. Temperature is not labeled in Kelvin.

## 4. Phase 2 — Project foundation

Phase 2 is complete and approved. It established one npm package, the React/Vite frontend, the initial loopback Fastify scaffold, shared TypeScript contracts, strict checking, linting, automated tests, and project documentation. Phase 3 extends that foundation as described below.

### Verified stable stack

Versions were checked against official project documentation and package metadata on December 15, 2026.

| Area | Pinned version |
| --- | --- |
| Node.js / npm | 24.24.0 LTS / 11.21.3 |
| TypeScript | 6.0.3 |
| React / React DOM | 19.3.1 |
| Vite / React plugin | 8.4.4 / 6.3.1 |
| Ant Design / icons | 6.7.4 / 6.3.4 |
| Fastify | 5.12.10 |
| @open-tuya/local | 0.2.2 |
| ESLint / typescript-eslint | 10.17.0 / 8.76.0 |
| Vitest | 5.1.2 |
| React Testing Library / DOM | 16.3.3 / 10.4.2 |
| Playwright | 1.66.0 |
| Geist / Geist Mono variable fonts | 5.3.1 / 5.3.1 |
| @fastify/static | 11.0.0 |

Vite 8 and Vitest 5 support Node 24; Vitest 5 supports Vite 8. TypeScript 6 is selected because the current stable typescript-eslint peer range supports TypeScript versions below 6.1. The stable Ant Design release supports React 18 and later. Fastify 5 supports Node 20 and later. The lockfile records exact transitive versions.

### Project layout

- **src/web:** React entry point, page, Ant Design theme, fonts, and global styles.
- **src/server:** Existing PoC CLI, discovery, profiles, Data Point mapping, DPAPI integration, plus the minimal Fastify bootstrap and runtime configuration.
- **src/shared:** Public contracts and capability definitions shared by web and server.
- **tests:** Vitest unit/component tests, existing Node.js PoC tests, PowerShell credential tests, and Playwright smoke tests.
- **scripts:** Windows operational helpers and the local development launcher.
- **docs:** Consolidated plan, physical evidence, testing instructions, and project structure.

The development server uses loopback port 4781 and development data under Local AppData. Production uses loopback port 4780 and a separate production data directory. Local environment files are ignored by Git; committed examples contain no credentials. Vite-exposed variables must never contain secrets.

### Shared contract boundary

The shared contracts represent only proven capabilities. Both profiles support power, white and color modes, white brightness from 10–1000, color brightness from 0–1000, RGB channels from 0–255, and relative CCT from 0–1000. RGB is the canonical application representation and contains full-value color; normalized color state carries brightness separately in its native range. Command brightness inputs use integer percentages from 1–100 and map to the native range. The server translates this contract to and from the lamps' DP24 HSV wire encoding. Kelvin calibration is unspecified. Device protocol identifiers and raw Data Points remain inside the server; API contracts do not contain keys or session material. Command results support requested, pending, confirmed, unavailable, unsupported, superseded, and failed outcomes.

## 5. Phase 3 — Local Backend

Phase 3 was reviewed and approved, and `phase-3-local-backend` is integrated into `main`. It adds production static serving on `127.0.0.1:4780`, the metadata API, isolated versioned JSON persistence with backup recovery, idempotent production import of PoC registrations, DPAPI CurrentUser reads, read-only `@open-tuya/local` state monitoring, authorized Ethernet discovery, rotating redacted logs, health diagnostics, and Windows Task Scheduler management scripts. Phase 7 stabilization reviewed the installed task lifecycle, completed a real sign-out/sign-in validation, and optimized the initial bundle; evidence and remaining limitations are in [Phase 7 stabilization](phase-7-stabilization.md).

The API includes health and state, discovery and metadata operations, preferences, and the individual and collective command route. State responses are normalized and no-store. Device state remains unknown (`null`) until read; DP24 HSV is private adapter data and public color state is canonical RGB with independent brightness. Phase 5 resolves every command target on the server and retains one result record per collective command.

The Phase 3 API, storage, security, and Windows lifecycle are documented in [phase-3-local-backend.md](phase-3-local-backend.md). Phase 4 individual behavior is documented in [phase-4-individual-control.md](phase-4-individual-control.md). Phase 5 collective behavior is documented in [phase-5-collective-control.md](phase-5-collective-control.md). Evidence is separated in [testing.md](testing.md).

## 6. Phases 4–7 and MVP completion

Phase 4 individual control, Phase 5 collective control, Phase 6, and Phase 7 stabilization are integrated into `main` at `4c14c8d`. The interface reuses the Phase 3 backend, profiles, CLI, credential store, Phase 5 contracts, and existing DeviceRuntime connections. Phase 7's AtLogon sign-out/sign-in evidence and task-history limitation are recorded in [Phase 7 stabilization](phase-7-stabilization.md). The MVP is complete. New development is limited to the approved Ghoul MK2 roadmap.

- **Phase 5 — Collective lighting control:** Reviewed, approved, and integrated into `main`. Supports individual devices, permanent groups, temporary selections, all registered devices, mixed-state aggregation, per-member results, and explicit preset/favorite application. Groups remain metadata until a command is explicitly requested.
- **Phase 6 — Liquid Glass interface:** Integrated into `main`. Includes responsive device/group browsing, the SVG bulb visual, individual and collective controls, temporary selections, metadata management, and revision-aware polling. See [Phase 6 interface validation](phase-6-interface.md) for the delivered interface.
- **Phase 7 — Stabilization:** The existing Windows task's current lifecycle and ownership, real AtLogon sign-out/sign-in result, WCAG 2.2 AA audit, responsive visual review, read-only discovery investigation, performance work, and final automated regression are documented in [Phase 7 stabilization](phase-7-stabilization.md). Task Scheduler Operational history is disabled, so the exact event behind the latest `0x800710E0`, the two historical task terminations, and the earlier one-candidate discovery incident cannot be confirmed. Software stabilization is complete.
- **Stage 8 — Advanced RGB effects and persistent lighting:** The 8.1 investigation and 8.2 implementation are complete. Phase 8.3 passed automated regression, the 60-minute production Session 0 lighting soak, and protocol/UI checks; the Stage 8 build is deployed under the preserved Password/AtLogon task. Final physical visual/typing observations during Stage 8 operations and a physical keyboard unplug/reconnect check have not been reported, so Stage 8 is deployed but not declared fully accepted. See the [lighting investigation](research/stage-8-lighting-validation.md) and [consolidated release evidence](research/stage-8-release-validation.md).

### Phase 4 individual command invariants

- `POST /api/v1/commands` accepts `device`, `group`, `selection`, and `all` targets with power, color, brightness, mode, or temperature. Phase 5 also accepts an explicit stored preset/favorite ID. Validation and reference resolution occur in the server; HTTP 202 returns `{ commandId, result }` with normalized public contracts. Individual requests preserve their legacy result shape.
- Public RGB channels are full-value color and color state stores native brightness separately. Brightness commands accept integer percent and map to native DP22 white brightness or DP24 HSV value in 10-unit steps. Temperature uses relative DP23 (0–1000, warmest at 0 and coolest at 1000). Never infer Kelvin values.
- Power writes DP20; mode writes DP21; white brightness writes DP22; relative temperature writes DP23; color and color brightness write DP24. No other DP is writable by the Phase 4 command path.
- Each device has one ordered 150 ms rate-limited queue with at most 100 outstanding commands. Unsent same-property color/brightness updates are coalesced, including at capacity, the last valid value is sent, and an unavailable device does not accumulate or replay commands. The bounded result history retains active aggregate commands and evicts only terminal records.
- Results distinguish requested, pending, confirmed, failed, unavailable, unsupported, and superseded per member. A collective result keeps one command ID and independent member outcomes; its aggregate status is `partial` when terminal outcomes differ. HTTP 202 and device ACK are not physical confirmation. Confirm by read or matching event; after a timeout, read before one retry. Per-mode confirmed settings are retained only in memory and restored after an explicit mode change.
- Partial DP events merge into the existing known values. Events from replaced connections and older responses cannot replace newer state. Snapshot revision advances when persisted metadata, public lamp state, availability, last-seen time, or command results change. Physical state and command results are not persisted per update.
- Startup and reconnect remain read-only. The existing Fastify loopback and local request protections remain in force; discovery and device communication stay on the authorized Ethernet/LAN path.

### Phase 5 collective command invariants

- Target resolution validates registered device, group, and selection references. Empty groups/selections are rejected; overlapping targets and duplicate selected IDs resolve to one member per registered device. A selection is request-local and never persists as a group.
- Group creation, edits, deletion, and membership changes persist metadata only and never write lighting state. A device may belong to multiple groups. Store validation rejects dangling references.
- Collective fan-out runs across devices in parallel and uses each member's existing client and ordered queue. Individual and collective commands for the same member preserve the same queue order. Queue saturation, unavailability, or unsupported capability is recorded for that member while other members proceed; no automatic rollback or later replay occurs.
- Aggregate lighting state is computed by the typed shared helper from each device's current normalized state. Power distinguishes all-on, all-off, mixed, unknown, and unavailable. Mode, RGB, brightness, and relative temperature distinguish uniform, mixed, unknown, unavailable, or not-applicable. Color/brightness are compared only for uniform color mode; temperature only for uniform white mode. No averages stand in for confirmed values.
- A stored preset or lighting favorite applies its explicit full white or RGB state only when requested. Its power, mode, brightness, RGB, and relative temperature are capability-checked and preserved. Lighting favorites are separate from favorite-device preferences.
- One command ID retains independent per-device outcomes. Snapshot revision changes as member results change. Active aggregate history cannot be evicted; mixed terminal outcomes yield `partial` and do not roll back successful lamps.

### Phase 3 persistence, security, and diagnostics

- Phase 3 stores versioned JSON for devices, groups, presets, favorites, preferences, and server settings under mode-specific Local AppData. The single writer validates snapshots and references, flushes a same-directory temporary file, and atomically replaces the primary while retaining a valid backup. Physical state begins unknown after restart.
- Local Keys remain protected by DPAPI CurrentUser. An unreadable credential makes only the affected lamp unavailable. API projections are allowlisted; keys, DPAPI blobs, raw payloads, and verbose driver errors do not enter static assets, API responses, or logs.
- Phase 3 rotates at most three 2 MiB local log files. Logs contain fixed event codes, mode, optional coarse lamp alias, and bounded counts. Health and startup diagnostics cover port conflicts, storage degradation, unavailable credentials, and disconnected lamps.

### Implemented Windows lifecycle

- `scripts/lumabyte.ps1` provides `Install`, `Reconfigure`, `Remove`, `Start`, `Stop`, `Restart`, and `Status` for the `\LumaByte` task. Install and Reconfigure use an AtLogon trigger with Task Scheduler Password logon under the same account/profile that protected Local Keys, with limited privileges and Run whether user is logged on or not. A local secure credential prompt supplies the password to Task Scheduler for secure storage. Never put the password in chat, files, external command-line arguments, logs, or Git. Registration errors fail closed; there is no InteractiveToken or S4U fallback.
- Use absolute paths for Node, the compiled entry point, working directory, and data directory. Configure `MultipleInstances=IgnoreNew`, no execution time limit, three one-minute restart attempts, and battery operation. Use the loopback bind to prevent duplicate instances. If the port belongs to another process, report the error and exit without affecting that process.
- The task directly runs the portable Node process with the TypeScript production launcher, which imports the compiled backend. Task Scheduler's running-instance EnginePID must match the only listener on port 4780. The task is idempotent, verifies ownership before removal and reconfiguration, preserves application data, waits for health on start, and waits for task and port release on stop. Background Stop/Restart use a local process-management named pipe so Fastify and device clients close cleanly; the legacy Interactive task uses Task Scheduler's stop operation during migration. Status reports trigger, logon type, background configuration, process ownership/session, port, health, read-only device counts, and log directory.
- Reconfiguration checks current health and device state through read-only GET requests, keeps the owned legacy task XML in memory, disables and stops it, registers the Password/AtLogon definition, starts it, and verifies task ownership, listener ownership, health, and both registered devices' known online states. If registration or verification fails, it restores the prior task definition and running state when possible. It does not change production data or DPAPI credentials. The password is requested through hidden local console input and is never saved in repository files or external process arguments. Phase 7 evidence and owner-run sign-in validation are documented separately.

## 7. Light Mode and visual identity

Light Mode is mandatory and exclusive across All Lights, Devices, Groups, Favorites, Peripherals, keyboard controls, drawers, and dialogs. Dark Mode and theme switching are prohibited. Preserve LumaByte's pearl-blue canvas, white-glass materials, graphite text, typography, spacing, borders, component styling, custom logo, favicon, title, discovery panel, scrollbars, and editable HEX/RGB controls. Use the established visual patterns to extend the workspace for keyboard control. The shared tokens and preservation requirements are documented in the [design system](design-system.md).

Use Ant Design `ConfigProvider` with `theme.defaultAlgorithm`, centralized tokens, public component APIs, Ant Design Icons, local Geist fonts, CSS, and reusable SVG. Respect reduced-motion preferences. Do not add continuous rendering, WebGL, Three.js, or particle libraries.

The delivered interface is responsive: three-column desktop at 1200 px and above, compact navigation and a drawer from 768–1199 px, and a single-column layout below 768 px. Preserve keyboard use, visible focus, screen-reader feedback, focus return, 44 px narrow-window action targets, zoom, and WCAG 2.2 AA contrast. Common text must reach 4.5:1 and applicable functional indicators 3:1 against the composed background; decorative borders are not functional indicators.

Retain the existing device, group, favorite, and discovery workflows, including their contextual control column and responsive drawer. Stage 4 extends these patterns for peripherals using the same Light Mode design system. Stage 5 uses the same presentation for mixed groups.

## 8. Test matrix and acceptance criteria

### Automated checks

- **Shared and unit tests:** Canonical RGB and HEX conversion, server-side HSV parsing/encoding, independent color brightness, relative CCT, brightness bounds, strict individual command validation, requested/pending/confirmed/failed/unavailable/unsupported/superseded outcomes, API redaction, and revision changes.
- **Command runtime simulations:** Exact DP20–24 mappings, one queue per device, ordering and 150 ms coalescing, final-value delivery, offline rejection/no replay, timeout reread before retry, partial/external reports, stale connection events, and preservation of the last confirmed state.
- **PoC regression:** Existing discovery, subnet validation, per-device profiles, safe command stages, restoration, interruption, and credential-store behavior. These tests use synthetic inputs and do not write to physical lamps.
- **Web tests:** Observable React behavior with React Testing Library in Vitest.
- **End-to-end:** Playwright smoke coverage of the initial local page and built assets, using local fonts.
- **Build checks:** Strict TypeScript for web, server, shared code, and tool configuration; ESLint; frontend production build; backend TypeScript build; and lockfile-consistent installation.
- **Security checks:** No Local Keys, cloud credentials, session secrets, device IDs, or machine-specific device records in Git, build output, logs, or API responses.

### Physical evidence and network scope

The Phase 1 physical report is accepted evidence for the two supported profiles. Phase 3 performs read-only discovery and state checks; Phase 4 exercises individual commands and Phase 5 collective commands through the production API. The final Phase 4 retest confirmed 24 individual commands across both lamps. Phase 5 confirmed collective power, RGB, brightness, white mode, relative temperature, favorite application, selection and group targets, mixed power after an individual change, and restoration of both initial states by API read/event evidence; no visual observation was made. An earlier discovery run returned one candidate for two registered lamps. During Phase 7, a read-only diagnostic received and accepted announcements from both lamps and the production scanner returned both candidates. The historical one-candidate incident did not reproduce and its original cause cannot be determined without historical packet/log evidence. Phase 5 physical outcomes are recorded separately in [testing.md](testing.md) and [phase-5-collective-control.md](phase-5-collective-control.md), alongside the historical Phase 3 and Phase 4 evidence. Automated runtime and API tests use fixtures and fake clients, clearly labeled as simulations. Internet-disconnection checks are excluded. Firewall rules and Smart Life bindings remain unchanged.

Phase 4 acceptance remains recorded above. Phase 5 acceptance is: all four targets resolve and deduplicate correctly; groups and request-local selections preserve metadata semantics; collective commands reuse existing queues and connections; mixed state and independent results are accurate; partial failures do not block available devices; presets/favorites apply explicitly; both real lamps respond through the production API; individual control remains compatible; typecheck, lint, tests, build, and E2E pass; and documentation is updated.

Phase 6 acceptance is: the placeholder is replaced by the responsive interface; all four targets and metadata workflows are available through the existing API; confirmed state remains distinct from preview, requested, pending, failed, partial, unavailable, and unsupported outcomes; mixed attributes and partial member outcomes remain explicit; unit, component, backend regression, build, lint, and Playwright checks pass; representative simulated-fixture screenshots are captured; and physical UI testing is reported separately from simulations. Physical restoration was attempted after the authorized session, but exact final state equality was not confirmed; see [Phase 6 interface validation](phase-6-interface.md). Phase 6 and the subsequent Phase 7 stabilization are integrated into `main`.

Phase 7 stabilization evidence is documented in [phase-7-stabilization.md](phase-7-stabilization.md). Fresh review verification passed typecheck, lint, the full unit/backend/PowerShell suite, production build, and 23 Chromium E2E scenarios. The task manager regression covers Password/AtLogon fail-closed registration, the hidden local password prompt, cancellation, migration ordering and recovery, process/listener ownership, and read-only health/device checks. The initial JavaScript bundle decreased from 909.77 kB to 786.77 kB without changing Vite's warning threshold. The WCAG 2.2 AA axe audit found no automated violations on the reviewed views; representative glass contrast pairs, keyboard/dialog behavior, forms, reduced motion, touch targets, zoom, and responsive layouts were also checked. The owner completed Password migration and a real AtLogon sign-out/sign-in check; the background task owned the healthy loopback listener in session 0 and both devices had known online state. `0x800710E0` is consistent with a duplicate trigger rejected by `IgnoreNew`, but the disabled Task Scheduler Operational log prevents confirming the exact event. The historical scheduler termination initiator and historical one-candidate discovery cause remain unknown. Stage 8 release evidence is recorded separately in [the Phase 8.3 report](research/stage-8-release-validation.md).

## 9. Security and operational constraints

- Keep full device IDs, local keys, DPAPI blobs, and device configuration outside Git, under the Windows user's Local AppData directory.
- Use DPAPI CurrentUser. Do not print secrets, put them in arguments or environment variables, or include them in logs.
- Keep the LAN discovery and device adapter bound to the authorized local network. Bind HTTP only to 127.0.0.1; do not disable Windows Firewall or open an inbound rule.
- Preserve Smart Life bindings. Do not reset or unlink lamps without separate authorization.
- Report physical evidence separately from simulated tests. Unknown firmware and differences between cloud product IDs and LAN product keys do not by themselves block already corroborated capabilities.

## 10. Approved Mancer Ghoul MK2 expansion

### Architecture and preserved behavior

Keep the Tuya protocol, LAN discovery, registrations, credentials, and `DeviceRuntime` command behavior intact. Lamp-only commands retain their existing API shapes, per-lamp clients and ordered queues, rate limits, coalescing, read-before-retry reconciliation, independent outcomes, and bounded history. The only approved runtime boundary change is an optional, read-only result notification for the mixed-operation coordinator.

A dedicated USB HID subsystem owns keyboard discovery, transport, queues, and results. The API coordinator routes mixed requests to each subsystem and collects member outcomes under one public operation ID. Keyboard or helper failure stays isolated from the lamp service. Startup and reconnect perform reads only, with zero lighting writes or replay. Production HTTP keeps its loopback binding on `127.0.0.1:4780` and its local request guard. Tuya traffic stays on the authorized Ethernet interface. Public contracts use normalized IDs and keep private identities, HID paths and reports, credentials, and driver errors out of responses and logs.

Keep lamp registrations, Local Keys, DPAPI CurrentUser credentials, existing task configuration, and separate development and production Local AppData. The approved v2 storage plan preserves existing lamp data and enables feature rollback by disabling HID in a v2-capable build.

### Individual keyboard control

The Peripherals view adds explicit registration and renaming, connection and capability information, and the last command result. Use a synchronized color picker, editable HEX/RGB, favorite colors, and RGB presets. Edits update the preview and an explicit Apply submits the qualified color action. The temporary RGB action is labeled accordingly. Show requested color, acknowledgement, and observed color separately. Effect options are capability-gated and each qualified effect command targets one keyboard.

### Mixed groups

**Shared color. Independent effects.** A saved mixed group may contain Tuya lamps and RGB keyboards. An explicit RGB action sends the same requested color to every compatible member through its own runtime. Members execute independently and report separate results, so an unavailable, unsupported, or failed member cannot block the others. Group RGB commands and RGB-only presets never broadcast effect-selection commands. Each keyboard retains its independently configured effect. Lamp-only groups, All Lights, temporary lamp selections, full-state presets, favorites, bookmarks, White Mode, and relative CCT keep their existing behavior.

### Hardware evidence and release gates

| Evidence status | Scope |
| --- | --- |
| Physically validated before Stage 8 | The previous Stage 7 temporary whole-board operation and the documented bounded development-session Stage 8 observations. See the Stage 6, Stage 7, and Stage 8 records for their separate protocol and owner visual evidence. |
| Stage 8 production protocol evidence | Sustained static RGB and software effects were exercised through the production UI and Session 0 helper. The consolidated 60-minute soak acknowledged 230,440 HID reports across 32,920 whole-board frames with no missed slots or reported transport errors. These are protocol/resource measurements, not visual color confirmation. |
| Still unverified | Stage 8 production visual/typing observations, physical keyboard unplug/reconnect, native effects, hardware brightness/speed/direction/power, configuration readback/persistence, hardware persistence, and per-key/zonal addressing. |
| Production context | Password/AtLogon Session 0 HID access and production task execution are qualified; Stage 8 remains pending the physical observations listed above. Startup and reconnection stay read-only. |

Stage 7's bounded temporary behavior and its physical observations remain historical evidence. Stage 8 implements sustained software-generated effects using the same qualified nonblack whole-board RGB report family; software brightness and speed are rendering parameters. Native effect labels from GHOUL are not verified device capabilities. Release status and outstanding physical gates are tracked in the [Stage 8 release record](research/stage-8-release-validation.md). See the [feasibility report](research/mancer-ghoul-mk2-feasibility.md) and the [implementation plan](research/mancer-ghoul-mk2-implementation-plan.md).

### Eight-stage roadmap

| Stage | Scope |
| --- | --- |
| 0 | Scope and architecture approval |
| 1 | USB integration foundation |
| 2 | Keyboard RGB engine |
| 3 | Backend API and shared contracts |
| 4 | Individual keyboard interface |
| 5 | Mixed group control |
| 6 | Advanced keyboard controls |
| 7 | Stabilization and release |
| 8 | Advanced RGB effects and persistent lighting: Phase 8.1 investigation, Phase 8.2 implementation, Phase 8.3 testing, stabilization, and release |

Stage 0 authorizes the architecture and completes the governance updates. Implementation starts only after owner review and authorization for Stage 1. Additional peripheral models, per-key patterns, media synchronization, scenes, automation, and unrelated features remain out of scope. The [implementation plan](research/mancer-ghoul-mk2-implementation-plan.md#15-eight-stage-implementation-roadmap) defines each stage's deliverables, checks, and acceptance gates.

## References

[Node.js release schedule](https://nodejs.org/en/about/previous-releases) · [React versions](https://react.dev/versions) · [Vite guide](https://vite.dev/guide/) · [Ant Design theme](https://ant.design/docs/react/customize-theme/) · [Fastify v5](https://fastify.dev/docs/latest/Guides/Migration-Guide-V5/) · [TypeScript 6.0](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-6-0.html) · [Vitest compatibility](https://vitest.dev/guide/) · [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/) · [Playwright](https://playwright.dev/docs/intro) · [Geist font license](https://github.com/vercel/geist-font/blob/main/LICENSE.txt)
