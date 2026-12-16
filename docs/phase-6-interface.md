# Phase 6 — Reactive Obsidian Aero Interface

Phase 6 replaces the temporary “Foundation ready” page with the production lighting workspace. The implementation is on `phase-6-reactive-obsidian-aero`, published for review and left unmerged. It uses the existing `/api/v1` API and Phase 5 target/result contracts; backend device drivers and command queues were not reimplemented.

## Interface

- Browse All Lights, Devices, Groups, and Favorites, with server/storage status and device availability visible in the shell.
- Open a device or group in the contextual control panel. Select All Lights or a temporary multi-device selection from the same target picker. Selection and browsing do not write lighting state or create groups.
- Control power, Color/White mode, RGB with an alpha-disabled ColorPicker, synchronized HEX/RGB fields, independent brightness, relative temperature, and explicitly applied saved lighting.
- View mixed values separately per attribute. The interface does not average colors or show arbitrary values as confirmed. Offline members remain visible, available members can still receive commands, and each result is shown per member.
- Discover and register authorized candidates using the existing routes. Rename or remove devices, mark devices as favorites, and create/edit/delete groups, presets, and lighting favorites. Private candidate fields and device identities are not rendered.
- View the reusable SVG `BulbVisual`; it uses confirmed device state and renders offline, unknown, off, preview, and pending states distinctly.

## API and interaction behavior

`src/web/api.ts` is a small typed client using relative `/api/v1` URLs. `useLumabyte()` polls every two seconds while the tab is visible, avoids overlapping polls, refreshes after mutations and on return to the tab, and ignores stale boot/revision snapshots. A mutation refresh waits for an in-flight poll before reading the post-mutation snapshot. Control drafts are owned by the control panel and survive an intermediate snapshot while the user edits.

Color and brightness input is coalesced for continuous interaction and the final input value is flushed on completion. Temperature uses the confirmed relative 0–1000 scale; the interface does not label it in Kelvin. Power and mode actions are explicit. HTTP 202 is labeled Requested, and confirmed visual state changes only from the normalized device snapshot or event. Result feedback differentiates Requested, Pending, Confirmed, Failed, Partial, Unavailable, Unsupported, and Superseded.

## Validation

Validated with the portable Node.js 24.24.0/npm 11.21.3 installation:

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed as part of `npm run build` |
| `npm run lint` | Passed |
| `npm test` | Passed: 74 Vitest tests, 70 backend/PoC Node tests, PowerShell credential-store tests with fictional material, and non-mutating management checks |
| `npm run build` | Passed; Vite emitted a 999.96 kB JavaScript chunk (316.60 kB gzip) advisory, with bundle optimization left to Phase 7 |
| `npm run test:e2e` | Passed: 7 Chromium scenarios against explicitly simulated API fixtures |

Playwright exercised 1440×900, 1024×768, 390×844, and a 512×384 CSS viewport representing a 200% zoomed 1024×768 window. It covered selection without commands, explicit temporary-selection commands without group creation, collective HTTP 202 feedback, device/group/favorite/preset management, discovery registration/privacy, partial failure with an offline simulated member, and horizontal overflow checks. All simulator IDs and records are visibly marked `SIMULATED`; these results are not physical evidence.

### Screenshot evidence

The screenshots are from the simulated fixture, not the physical lamps:

- [Desktop, 1440×900](screenshots/phase-6/simulated-desktop-1440x900.png)
- [Tablet, 1024×768](screenshots/phase-6/simulated-tablet-1024x768.png)
- [Mobile, 390×844](screenshots/phase-6/simulated-mobile-390x844.png)

Each screenshot was inspected. The navigation, device cards, and primary actions remain visible at all three sizes, and the browser reported no horizontal overflow. At 1024 px and below, contextual controls move to a Drawer; the desktop control column has its own vertical scrolling area.

## Authorized production UI session

The production application ran at `http://127.0.0.1:4780` in production mode on loopback. Before testing, the health route reported healthy storage and two online devices with known state. Commands were issued using Playwright interactions with the actual interface; normalized `/api/v1/state` reads supplied the confirmation checks. The test completed these assertions on the two registered lamps:

- Eight RGB readbacks: red, green, blue, and purple on each lamp.
- Four brightness endpoint readbacks: minimum and maximum on each lamp.
- Four relative-temperature endpoint readbacks: warm and cool on each lamp.
- Four power readbacks: both off, both on, one off to create a mixed state, and both on again.
- The interface displayed Mixed while the two lamps had different power states.

The test then attempted to restore each captured initial state through the UI. The full final-state equality check did not pass, so exact restoration is **not confirmed**. A final read-only summary showed both devices online, both powered on, and mixed lighting modes, matching the initial aggregate power/mode pattern. Brightness is exposed as integer percent and the public command contract maps it in ten-unit steps; the restore check did not identify the differing field. No visual observation of the physical lamps was made. No discovery, reset, unlink, firewall, or internet-disconnection action was part of this session.

The physical session must be read as production device read/event evidence only. It is separate from the simulated offline, pending, partial-failure, and viewport checks above. Before claiming a fully restored physical state, capture and compare a new complete initial/final snapshot in a separately authorized session.

## Run locally

Build once, then start the production server from PowerShell with the portable Node.js directory on the current process PATH:

```powershell
$nodeHome = Join-Path $env:LOCALAPPDATA 'LumaByte\tools\node-v24.24.0-win-x64'
$env:PATH = "$nodeHome;$env:PATH"
npm run build
npm start
```

The production service remains bound to `127.0.0.1`; the browser URL is `http://localhost:4780`. Development and production stores remain separate under Local AppData. The Phase 7 scheduled-task installation and final bundle optimization remain out of scope.
