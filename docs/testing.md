# Testing

Run commands with the portable Node.js 24 installation described in the [README](../README.md).

## Automated checks

| Check | Command | Scope |
| --- | --- | --- |
| Strict typecheck | `npm run typecheck` | Web, server, shared contracts, tests, and tool configuration |
| Lint | `npm run lint` | TypeScript and JavaScript source/configuration |
| Unit and component tests | `npm run test:web` | Vitest contracts, runtime configuration, and React Testing Library |
| PoC regression | `npm run test:poc` | Discovery, profiles, network checks, guarded validation and restoration using synthetic clients |
| Credential store | `npm run test:powershell` | DPAPI helper behavior with fictional key material only |
| Complete automated suite | `npm test` | Vitest, PoC regression, and PowerShell credential tests |
| Browser smoke | `npm run test:e2e` | Playwright against the production frontend build |
| Production build | `npm run build` | Strict typecheck, Vite frontend, and TypeScript backend |

Install the Chromium test browser once when needed:

```powershell
npx playwright install chromium
```

## Physical evidence and LAN scope

The accepted Phase 1 physical results are recorded in [phase-0-1-progress.md](phase-0-1-progress.md). They cover both lamps' LAN reads, power, RGB, brightness, native white, relative color temperature, parallel operation, recovery, and partial failure. Phase 2 regression tests use simulated clients and do not send lamp commands.

Device discovery and control use the local LAN. Internet disconnection is not a required test condition. Keep Windows Firewall enabled and Smart Life bindings intact. Report physical evidence separately from test fixtures and simulations.

## Test data and secrets

Fixtures use synthetic identities and values. Test keys are fictional. Local Keys, cloud credentials, session secrets, full device IDs, and machine-specific device records must not appear in Git, frontend build output, logs, or test reports.
