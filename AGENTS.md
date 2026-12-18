# Repository instructions

- Follow [the consolidated plan](docs/lumabyte-plan.md). MVP Phases 0–7 are integrated into `main` at `4c14c8d`. The owner authorizes the Mancer Ghoul MK2 integration, its dedicated USB HID subsystem, and mixed lamp and keyboard groups under the [eight-stage implementation plan](docs/research/mancer-ghoul-mk2-implementation-plan.md). LumaByte uses Light Mode exclusively; Dark Mode and theme switching are prohibited. Unrelated features and later MVP phases remain out of scope. Use `research/mancer-ghoul-mk2` and obtain owner approval before starting each subsequent stage. Do not create another branch or worktree. Merges and pushes require separate owner authorization.
- Preserve any existing Phase 7 worktree, the installed Password/AtLogon task, and its checkout. Any outstanding migration to the permanent `main` checkout must wait for the owner to run `Reconfigure` locally. Do not change the scheduled task during preparation, remove application data, sign out, reboot, shut down, or interrupt the owner's session. See [Phase 7 stabilization](docs/phase-7-stabilization.md) for the worktree-era record and unavailable task history, and [the README](README.md) for the reported migration to `main`.
- Use native Windows, PowerShell, npm, and strict TypeScript. Keep code, interface text, commits, and technical documentation in English.
- Preserve the portable Node.js 24 installation. Do not modify the global Windows PATH; use a process-local PATH when needed.
- Never store or print Local Keys, cloud credentials, session secrets, full physical device IDs, or machine-specific device records in code, arguments, environment variables, logs, documentation, screenshots, build output, or Git. Public application UUIDs are normalized API identifiers.
- Keep credential blobs and device identity data outside the repository. Protect Local Keys with DPAPI CurrentUser.
- Preserve the existing CLI, lamp profiles, Data Point mappings, LAN discovery, credential store, backend contracts, and Phase 5 command behavior. Production Tuya communication stays on the local LAN and HTTP binds only to loopback.
- Do not reset or unlink devices without authorization. Stage 0 is documentation only. Obtain separate owner authorization for physical tests and each new hardware write family. Report physical evidence separately from simulations, distinguishing lamp read/event confirmation, keyboard protocol acknowledgement, and owner visual observations.
- Do not require or run an internet-disconnection test. Internet connectivity does not change the local LAN communication architecture.
- Production HTTP must bind only to `127.0.0.1`. Tuya discovery and device communication stay on the authorized Ethernet interface. Preserve the local request guard. Do not add CORS, authentication, HTTPS, firewall rules, or LAN exposure.
- Startup and reconnect are read-only. Never replay commands or write lighting Data Points or HID lighting reports during startup or reconnect.
- Individual and collective lamp commands continue to use the existing `DeviceRuntime` clients and ordered queues. Preserve rate limits, coalescing, reconciliation, independent member outcomes, and bounded history without evicting active commands. Never defer commands for an offline lamp.
- Keep development and production data separate under Local AppData. Import PoC identity records without copying DPAPI blobs or key material.
- Validate API input and return normalized public contracts only. Keep private identities, IPs, keys, raw payloads, HID reports and paths, serials, and driver errors out of API responses and logs.
- Use the installed Task Scheduler actions through `scripts/lumabyte.ps1`. The background task uses an AtLogon trigger, Password logon type, and the same Windows account/profile as DPAPI CurrentUser. Request the password only through the local secure credential prompt; never put it in chat, files, external command-line arguments, logs, or Git. Never fall back to InteractiveToken or use S4U. Do not terminate an unrelated process occupying port 4780.
- Keep migration health and device verification read-only. Do not send physical lighting commands. Preserve the existing task definition in memory before migration; if migration fails, restore its prior configuration and running state when possible, including Password logon credentials supplied at the local secure prompt. Preserve application data and DPAPI credentials, and report recovery instructions if restoration fails.
- Use Light Mode exclusively through Ant Design `ConfigProvider`, `theme.defaultAlgorithm`, and the shared tokens in the [design system](docs/design-system.md). Dark Mode and theme switching are prohibited. Preserve LumaByte’s pearl-blue canvas, white-glass surfaces, typography, borders, spacing, components, logo, favicon, browser title, discovery panel, scrollbars, and responsive accessibility. Extend the existing patterns for keyboards. Keep one palette and preserve existing screens and workflows.
- Run strict TypeScript, lint, stage tests, and relevant regressions before each stage commit. Use the existing npm checks and report hardware observations separately from fixture-based tests.

## Ghoul MK2 architecture

- Keep USB HID in a dedicated keyboard subsystem with its own transport, queues, and command results. `DeviceRuntime` continues to handle Tuya lamps. The approved API coordinator dispatches mixed operations to both existing lamp and new keyboard execution paths. Its only approved addition at the Tuya runtime boundary is an optional read-only result notification.
- **Shared color. Independent effects.** Mixed groups may contain Tuya lamps and RGB keyboards. A group RGB request sends one color to all compatible members, with independent execution and outcomes. A member failure leaves other members eligible to proceed. Group RGB actions and RGB presets never select effects. Each verified effect command targets one keyboard.
- The only fully qualified keyboard lighting action remains the temporary single-frame whole-board RGB behavior. Stage 2 is closed under the explicitly restricted validation scope: Test D is `WAIVED_BY_OWNER`, its original physical disconnect failure remains recorded, and physical disconnect behavior was not revalidated after the fix. Native removal lifecycle regression tests passed. The earlier Test E self-`SIGTERM` attempt failed before graceful shutdown, with one accepted report and no manager ACK; its delivery remains uncertain. Never retry an uncertain report. The subsequent owner-authorized Test E used IPC and the isolated Fastify close hook: one complete `#FE0000` frame received seven ACKs, shutdown cancelled the inter-frame wait, cleanup terminated the helper, and read-only initialization reopened the collection without replay. No visual observation was reported for this run. The 3,000 ms physical duration boundary and visual restoration timing remain unmeasured. Keep continuous RGB disabled in production; the ongoing RGB and Stage 5 shared-color release gates remain open. Other colors, persistence, effect selection, brightness, speed, direction, and per-key RGB remain unverified. Production enablement still requires the separate Session 0 vendor HID gate at Stage 7.

## Ghoul MK2 roadmap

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
