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
| Browser smoke | `npm run test:e2e` | Playwright against the production frontend build |
| Production build | `npm run build` | Strict typecheck, Vite frontend, and TypeScript backend |

Automated command-runtime tests use fake clients and synthetic data. They cover conversion and rounding, independent brightness, relative temperature limits, explicit mode changes, validation, queue ordering and coalescing, offline rejection, timeout read-before-retry, command status reconciliation, partial/external reports, stale connection events, state revisions, and API redaction. These simulations do not establish physical lighting behavior.

Install the Chromium test browser once when needed:

```powershell
npx playwright install chromium
```

## Physical evidence and LAN scope

The accepted Phase 1 physical results are recorded in [phase-0-1-progress.md](phase-0-1-progress.md). They cover both lamps' LAN reads, power, RGB, brightness, native white, relative color temperature, parallel operation, recovery, and partial failure. Phase 3 production evidence is recorded in [phase-3-local-backend.md](phase-3-local-backend.md). Phase 4 production API and physical readback evidence is recorded separately in [phase-4-individual-control.md](phase-4-individual-control.md); do not combine it with fixture-based tests.

In the final Phase 4 production API retest, both registered lamps were online with known state. The API returned confirmed outcomes for 24 individual commands across both lamps, and restoration commands were confirmed. Earlier production checks found one discovery candidate on each of two scans and confirmed that restart reads state without replaying commands. The candidate-count discrepancy remains unresolved. This is device read/event evidence, not a new visual observation. Reconnect and external-report tests remain simulated.

Device discovery and control use the local LAN. Internet disconnection is not a required test condition. Keep Windows Firewall enabled and Smart Life bindings intact. Startup/reconnect state checks are read-only, and command writes use the existing DeviceRuntime connection.

## Test data and secrets

Fixtures use synthetic identities and values. Test keys are fictional. Local Keys, cloud credentials, session secrets, full device IDs, and machine-specific device records must not appear in Git, frontend build output, logs, documentation, or test reports.
