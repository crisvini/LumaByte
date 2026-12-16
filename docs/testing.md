# Testing

Run commands with the portable Node.js 24 installation described in the [README](../README.md).

The backend uses the Fastify 5 compatible `@fastify/static` 11.x line; compatibility is listed in the [official plugin table](https://github.com/fastify/fastify-static). The Windows task script uses the inbox `ScheduledTasks` module; Microsoft documents its [task registration](https://learn.microsoft.com/powershell/module/scheduledtasks/register-scheduledtask), [triggers](https://learn.microsoft.com/powershell/module/scheduledtasks/new-scheduledtasktrigger), [principal logon types](https://learn.microsoft.com/powershell/module/scheduledtasks/new-scheduledtaskprincipal), and [settings](https://learn.microsoft.com/powershell/module/scheduledtasks/new-scheduledtasksettingsset).

## Automated checks

| Check | Command | Scope |
| --- | --- | --- |
| Strict typecheck | `npm run typecheck` | Web, server, shared contracts, tests, and tool configuration |
| Lint | `npm run lint` | TypeScript and JavaScript source/configuration |
| Unit and component tests | `npm run test:web` | Vitest contracts, color conversion, command validation, runtime configuration, and React Testing Library |
| PoC and backend regression | `npm run test:poc` | Discovery, profiles, color state, partial DP events, command queue/reconciliation, API outcomes, network checks, guarded validation and restoration using synthetic clients |
| Windows task manager | `npm run test:management` | Absolute paths, task settings, ownership checks, and non-mutating status; does not install or remove a task |
| Credential store | `npm run test:powershell` | DPAPI helper behavior with fictional key material only |
| Complete automated suite | `npm test` | Vitest, PoC/backend regression, credential, and management-script tests |
| Browser E2E | `npm run test:e2e` | Chromium flows against the production frontend build and explicitly simulated API fixtures |
| Production build | `npm run build` | Strict typecheck, Vite frontend, and TypeScript backend |

Automated command and API tests use fake clients and synthetic data. They cover conversion and rounding, independent brightness, relative temperature limits, explicit mode changes, target validation and resolution, deduplication, group integrity, temporary selections, mixed attribute states, queue ordering and coalescing, parallel dispatch, offline and unsupported members, partial results, bounded history, explicit preset/favorite application, timeout read-before-retry, external reports, stale connection events, state revisions, and API redaction. These simulations do not establish physical lighting behavior.

Phase 5 validation with the portable Node.js 24.24.0 installation passed `npm run typecheck`, `npm run lint`, `npm test` (41 Vitest tests and 70 Node tests, plus the fictional-key credential and non-mutating management checks), `npm run build`, and `npm run test:e2e` (one Chromium smoke test). The build retains the existing 640.33 kB chunk-size advisory; bundle optimization remains Phase 7 work.

Phase 6 validation with Node.js 24.24.0/npm 11.21.3 passed `npm run typecheck`, `npm run lint`, `npm test` (82 Vitest tests and 70 Node/PoC tests, plus the fictional-key credential and non-mutating management checks), `npm run build`, and `npm run test:e2e` (15 Chromium scenarios). The E2E run includes light Liquid Glass material, logo and favicon metadata, scrollbars inset in the control frames without arrows, pending discovery glass, control access, and screenshots at the requested desktop, tablet, and mobile sizes. The frontend bundle is 1002.02 kB minified JavaScript (317.17 kB gzip). Simulated screenshot comparisons are linked from `phase-6-interface.md`. The zoom check uses a 512×384 CSS viewport representing a 200% zoomed 1024×768 window.

Phase 7 checks passed `npm run typecheck`, `npm run lint`, `npm test` (85 Vitest and 70 Node tests plus both PowerShell checks), `npm run build`, and `npm run test:e2e` (19 Chromium scenarios with simulated devices). The browser checks include on-demand management, discovery, and color-picker loading, keyboard focus on the picker, and the narrow discovery label. Production read-only and scheduled-task observations, performance measurements, and remaining limits are in [Phase 7 stabilization](phase-7-stabilization.md).

Install the Chromium test browser once when needed:

```powershell
npx playwright install chromium
```

## Physical evidence and LAN scope

The accepted Phase 1 physical results are recorded in [phase-0-1-progress.md](phase-0-1-progress.md). They cover both lamps' LAN reads, power, RGB, brightness, native white, relative color temperature, parallel operation, recovery, and partial failure. Phase 3 production evidence is recorded in [phase-3-local-backend.md](phase-3-local-backend.md). Phase 4 production API and physical readback evidence is recorded separately in [phase-4-individual-control.md](phase-4-individual-control.md); do not combine it with fixture-based tests.

In the final Phase 4 production API retest, both registered lamps were online with known state. The API returned confirmed outcomes for 24 individual commands across both lamps, and restoration commands were confirmed. Earlier production checks found one discovery candidate on each of two scans and confirmed that restart reads state without replaying commands. The candidate-count discrepancy remains unresolved. This is device read/event evidence, not a new visual observation. Reconnect and external-report tests remain simulated.

For Phase 5, the production API reported two registered lamps online with known initial state. The initial states differed by lighting mode, and both were powered on. Using the production API, both members confirmed collective power on and off, color mode, one shared RGB value, white mode, relative temperature, and a stored lighting favorite through a temporary group. A temporary selection brightness command confirmed on both members. An individual power command then produced a mixed-power readback; a following collective command confirmed both on. Per-device preset applications restored each starting state, and the final API readback matched both initial states. Temporary group and presets were removed successfully. Every submitted member result was confirmed; the mixed state was observed from normalized state reads. No visual observation was made, so this is production device read/event evidence only. No lamp was disconnected.

The Phase 5 session used the production API after the non-mutating task status check reported the scheduled task uninstalled and port 4780 stopped. The local production server was started for the session and stopped after restoration. The collective API contract and mixed-state helper are documented in [Phase 5 collective control](phase-5-collective-control.md).

The Phase 6 production UI session started the built interface on loopback port 4780 after a read-only health/state check found healthy storage and two online lamps. Playwright issued commands through the rendered controls and checked normalized state readbacks. Red, green, blue, and purple each read back on both lamps (eight RGB checks); minimum and maximum brightness read back on each lamp (four endpoint checks); warm and cool relative temperature read back on each lamp (four endpoint checks); both lamps were confirmed off and on, then one was turned off to display Mixed before both were turned on (four power transitions). The UI showed Mixed during the one-off condition. These are physical device read/event results, not visual observation.

The UI attempted to restore each captured initial state. The full final-state equality check failed, so exact restoration is not confirmed. A redacted final read-only summary still showed two online devices, both powered on, with mixed modes, matching the initial aggregate power/mode pattern. The UI exposes integer percentage brightness, mapped in ten-unit native steps; the final comparison did not identify the differing field. No physical screenshot was retained, and no visual inspection of the lamps was made. The app remains available locally for review. Full details are in [Phase 6 interface validation](phase-6-interface.md).

Device discovery and control use the local LAN. Internet disconnection is not a required test condition. Keep Windows Firewall enabled and Smart Life bindings intact. Startup/reconnect state checks are read-only, and command writes use the existing DeviceRuntime connection.

## Test data and secrets

Fixtures use synthetic identities and values and show `SIMULATED` in the interface. Test keys are fictional. Phase 6 screenshots use only simulated fixtures. Local Keys, cloud credentials, session secrets, full device IDs, and machine-specific device records must not appear in Git, frontend build output, logs, documentation, screenshots, or test reports.
