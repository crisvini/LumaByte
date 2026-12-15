# LumaByte — Consolidated Development Plan

*Your lights. Your rules.*

**Reviewed:** December 15, 2026
**Target:** Personal lighting control in a browser on the owner's Windows 11 PC.

## 1. Product and architecture

LumaByte is a local application. In production, one Node.js process serves the React interface and API on loopback at port 4780. The browser runs on the same PC. The backend communicates with the lamps over the local network. A future Windows Task Scheduler entry may start the compiled server independently of the browser.

The MVP includes device discovery and manual registration, stable application IDs, names, state and availability, reconnect handling, power, RGB, brightness, native white, relative color temperature, groups, favorites, and presets.

- **Personal use:** HTTP is bound to loopback. Phone access, LAN exposure, external hosting, accounts, sessions, pairing, HTTPS, and certificates are out of scope.
- **Interface:** Reactive Obsidian Aero, dark mode only, Ant Design, and lighting visuals derived from confirmed device state. Desktop is primary; narrow windows and zoom remain usable.
- **Command safety:** Startup and reconnect read state; they never replay earlier commands. Timed-out writes are reconciled by reading before any retry.
- **Networking:** The application uses local LAN communication for device discovery and control. A test that disconnects internet access is not a project requirement.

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

Phase 2 is the current authorized phase. It establishes one npm package, a React/Vite frontend, a minimal loopback Fastify scaffold, shared TypeScript contracts, strict checking, linting, automated tests, and documentation. It does not implement the device API, persistence, scheduled startup, or final control interface.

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

The shared contracts represent only proven capabilities. Both profiles support power, the white and color modes, white brightness from 10–1000, HSV color values, and relative CCT from 0–1000. Kelvin calibration is unspecified. Device protocol identifiers and raw Data Points remain inside the server; API contracts do not contain keys or session material.

## 5. Future phases

These phases are documented as roadmap only and are not authorized by this task.

- **Phase 3 — Local backend:** Device and group APIs, persistence, DPAPI integration, diagnostics, production static serving, Task Scheduler operations, and PowerShell management commands. Keep the server on loopback.
- **Phase 4 — Individual control:** Power, RGB, brightness, native white, and relative CCT according to each confirmed profile. Reconcile command results with device reads/events.
- **Phase 5 — Group control:** Groups, temporary selections, all devices, favorites, presets, mixed state, and per-device partial results.
- **Phase 6 — Complete interface:** Responsive device and group layouts, accessible controls, SVG bulb visual, and the full Reactive Obsidian Aero system.
- **Phase 7 — Stabilization:** Windows installation and lifecycle, performance, accessibility, visual review, network recovery, and capability status per device.

## 6. Reactive Obsidian Aero

Use approximately 50% Liquid Glass for depth and restrained translucent surfaces, 30% Frutiger Aero for local specular highlights and tactile lighting controls, and 20% Obsidian for a dark monochrome structure. Avoid a generic enterprise appearance, dominant neon, or literal copies of references.

| Tokens | Initial values |
| --- | --- |
| Surfaces | Background #08090B; secondary #121316; smoked glass #202226; raised #292B30; decorative border #303238 |
| Text and controls | Text #FAFAFA; secondary #A1A1AA; primary Crystal #E4E4E7; disabled #71717A; functional outline #8E929E |
| Semantic colors | Success #30D158; warning #FFD60A; error #FF453A; information #64D2FF |
| Lighting presets | Red #FF453A; orange #FF9F0A; yellow #FFD60A; green #30D158; cyan #64D2FF; blue #0A84FF; purple #BF5AF2; pink #FF375F |
| Dimensions and motion | 8 px spacing; 8/12/20/24/28 px and pill radii; 1 px borders; 150/250/350 ms transitions; initial 16 px blur |
| Typography | Local WOFF2 Geist and Geist Mono fonts under SIL OFL. Use mono for HEX, RGB, and technical values. |

Use Ant Design ConfigProvider with darkAlgorithm and one dark theme regardless of operating-system appearance. Mount the application inside Ant Design App context. Use public component APIs, CSS, and reusable SVG. Keep opaque high-contrast surfaces as the base; limit backdrop blur to a few surfaces and respect reduced-motion preferences. Do not add continuous rendering, WebGL, Three.js, or particle libraries.

The eventual interface is responsive: three-column desktop at 1200 px and above, compact navigation and a drawer from 768–1199 px, and a single-column layout below 768 px. Preserve keyboard use, visible focus, screen-reader feedback, focus return, 44 px narrow-window action targets, zoom, and WCAG 2.2 AA contrast.

## 7. Test matrix and acceptance criteria

### Automated checks

- **Shared and unit tests:** HSV parsing/encoding, device capability contracts, relative CCT, brightness bounds, target resolution, mixed state, pending and confirmed command results, and per-device failures. Fixtures must identify simulated data.
- **PoC regression:** Existing discovery, subnet validation, per-device profiles, safe command stages, restoration, interruption, and credential-store behavior. These tests use synthetic inputs and do not write to physical lamps.
- **Web tests:** Observable React behavior with React Testing Library in Vitest.
- **End-to-end:** Playwright smoke coverage of the initial local page and built assets, using local fonts.
- **Build checks:** Strict TypeScript for web, server, and shared code; ESLint; frontend production build; backend TypeScript build; and lockfile-consistent installation.
- **Security checks:** No Local Keys, cloud credentials, session secrets, device IDs, or machine-specific device records in Git, build output, logs, or API responses.

### Physical evidence and network scope

The Phase 1 physical report is accepted evidence for the two supported profiles. Do not repeat those tests during Phase 2. LAN is the production device transport; automated tests may use fixtures and mock clients, clearly labeled as simulations. No test requires disabling or disconnecting internet access. Firewall rules and Smart Life bindings remain unchanged.

The Phase 2 exit criteria are: organized package layout, compatible pinned dependencies and lockfile, working minimal frontend and backend builds, strict TypeScript, lint, automated tests, production build, preserved PoC CLI and LAN code, protected credentials, and updated documentation.

## 8. Security and operational constraints

- Keep full device IDs, local keys, DPAPI blobs, and device configuration outside Git, under the Windows user's Local AppData directory.
- Use DPAPI CurrentUser. Do not print secrets, put them in arguments or environment variables, or include them in logs.
- Keep the LAN discovery and device adapter bound to the authorized local network. Bind HTTP only to 127.0.0.1; do not disable Windows Firewall or open an inbound rule.
- Preserve Smart Life bindings. Do not reset or unlink lamps without separate authorization.
- Report physical evidence separately from simulated tests. Unknown firmware and differences between cloud product IDs and LAN product keys do not by themselves block already corroborated capabilities.

## References

[Node.js release schedule](https://nodejs.org/en/about/previous-releases) · [React versions](https://react.dev/versions) · [Vite guide](https://vite.dev/guide/) · [Ant Design theme](https://ant.design/docs/react/customize-theme/) · [Fastify v5](https://fastify.dev/docs/latest/Guides/Migration-Guide-V5/) · [TypeScript 6.0](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-6-0.html) · [Vitest compatibility](https://vitest.dev/guide/) · [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/) · [Playwright](https://playwright.dev/docs/intro) · [Geist font license](https://github.com/vercel/geist-font/blob/main/LICENSE.txt)
