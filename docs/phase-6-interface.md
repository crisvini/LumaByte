# Phase 6 — LumaByte Lighting Workspace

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
| `npm run typecheck` | Passed |
| `npm run lint` | Passed |
| `npm test` | Passed: 82 Vitest tests, 70 backend/PoC Node tests, PowerShell credential-store tests with fictional material, and non-mutating management checks |
| `npm run build` | Passed. Vite emitted a chunk size advisory for the 1002.02 kB JavaScript bundle (317.17 kB gzip). |
| `npm run test:e2e` | Passed: 15 Chromium scenarios against explicitly simulated API fixtures, including Liquid Glass states, discovery scan material, inset control scrollbars, and screenshot capture |

Playwright exercised 1440×900, 1024×768, 390×844, and a 512×384 CSS viewport representing a 200% zoomed 1024×768 window. It covered selection without commands, explicit temporary-selection commands without group creation, collective HTTP 202 feedback, device/group/favorite/preset management, discovery registration/privacy, partial failure with an offline simulated member, and horizontal overflow checks. All simulator IDs and records are visibly marked `SIMULATED`; these results are not physical evidence.

### Screenshot evidence

The screenshots are from the simulated fixture, not the physical lamps:

- [Desktop, 1440×900](screenshots/phase-6/simulated-desktop-1440x900.png)
- [Tablet, 1024×768](screenshots/phase-6/simulated-tablet-1024x768.png)
- [Mobile, 390×844](screenshots/phase-6/simulated-mobile-390x844.png)

Each screenshot was inspected. The navigation, device cards, and primary actions remain visible at all three sizes, and the browser reported no horizontal overflow. At 1024 px and below, contextual controls move to a Drawer; the desktop control column has its own vertical scrolling area.

### Liquid Glass visual refinement

The refined visual direction uses light mode as the only appearance: a pearl-blue canvas with restrained cyan, lavender, and warm ambient light, graphite text, 24 px backdrop blur, and layered crystal reflections. Primary, elevated, and interactive materials use centralized white-glass tokens at 0.42, 0.58, and 0.38 opacity, with spectral refraction and internal edge highlights. The supplied LumaByte logo appears directly on the sidebar with its original transparent edges and as the browser favicon. The browser tab title is `LumaByte · Local Lighting Control`; the page description identifies the app as a private local lighting controller. The discovery icon and pending scan card also use the light interactive/elevated glass materials. Device-card halos use only confirmed online, powered-on color. The existing ColorPicker, editable HEX/RGB inputs, brightness and relative-temperature sliders, and command behavior remain in place.

These comparisons use the simulated API fixture. The refined desktop image shows the Studio lamp selected so the editable color controls are visible. The mobile and tablet images show the main workspace. E2E tests open the Controls Drawer at both 1024 px and 390 px and check the glass material, input access, and horizontal overflow. Scroll tests verify that both the desktop column and the Controls Drawer place the scrollbar beside the inner card, with room inside the outer frame and without arrow buttons.

| Viewport | Before | Previous dark glass | First light glass | Refined light glass |
| --- | --- | --- | --- |
| Desktop, 1440x900 | [Before](screenshots/liquid-glass/before-desktop-1440x900.png) | [Dark](screenshots/liquid-glass/after-desktop-1440x900.png) | [Light](screenshots/liquid-glass/light-desktop-1440x900.png) | [Refined](screenshots/liquid-glass/refined-desktop-1440x900.png) |
| Tablet, 1024x768 | [Before](screenshots/liquid-glass/before-tablet-1024x768.png) | [Dark](screenshots/liquid-glass/after-tablet-1024x768.png) | [Light](screenshots/liquid-glass/light-tablet-1024x768.png) | [Refined](screenshots/liquid-glass/refined-tablet-1024x768.png) |
| Mobile, 390x844 | [Before](screenshots/liquid-glass/before-mobile-390x844.png) | [Dark](screenshots/liquid-glass/after-mobile-390x844.png) | [Light](screenshots/liquid-glass/light-mobile-390x844.png) | [Refined](screenshots/liquid-glass/refined-mobile-390x844.png) |

Playwright sets the requested viewport sizes before each capture. The mobile images use full-page capture to show content below the first 844 px viewport; the refined mobile PNG is 390×1322 pixels tall.

The discovery Drawer scan-in-progress surface has a separate exact-viewport capture with a held simulated API response: [Discovery at 390×844](screenshots/liquid-glass/refined-discovery-mobile-390x844.png).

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

The production service remains bound to `127.0.0.1`; the browser URL is `http://localhost:4780`. Development and production stores remain separate under Local AppData. At Phase 6 acceptance, scheduled-task installation and final bundle optimization were deferred to Phase 7; both were completed there. The current task checkout migration is documented in [Phase 7 stabilization](phase-7-stabilization.md).
