# Phase 7 Stabilization

Phase 7 retains the Light Mode Liquid Glass identity, existing LAN adapters, DPAPI CurrentUser store, per-device command queues, and loopback-only server. No new physical lighting commands were issued during this work. The results below distinguish production reads from simulated interactions.

## Performance

The Vite source map identified Ant Design, React DOM, and their component dependencies as the largest source contributors; source-map source sizes are not minified bundle attribution. Management, discovery, and the color picker load on first use; management and discovery stay mounted after their first opening. The initial workspace and target controls render before these workflows are opened.

| Production build | Before | After |
| --- | ---: | ---: |
| Initial JavaScript | 1,002.02 kB | 909.77 kB |
| Initial JavaScript gzip | 317.17 kB | 290.18 kB |
| Complete asset directory, including the logo and fonts | 3,240,308 bytes | 3,247,528 bytes |

The lazy chunks are management 27.73 kB (8.62 kB gzip), discovery 3.60 kB (1.55 kB gzip), color picker 31.77 kB (10.59 kB gzip), shared modal 31.84 kB (12.41 kB gzip), and shared popover 4.51 kB (2.01 kB gzip). The total asset size increased slightly because shared code and chunk metadata are distributed across files. The initial chunk remains above Vite's 500 kB warning threshold; the threshold was not changed.

## Windows task and production reads

The `LumaByte` task was installed on this machine with an AtLogon trigger and an interactive token under the current Windows account, using the portable Node 24.24.0 executable. The explicit `-InteractiveLogon` option avoids a password prompt. This configuration starts after sign-in, not before it; a reboot/sign-in trigger test has not been performed. The task points to the Phase 7 worktree and its build, so that directory must remain available until the task is reinstalled from a durable checkout.

Installation was idempotent. An existing unmanaged LumaByte process initially occupied the port; Start rejected the occupied port without terminating it. After verifying its executable, owner, production launcher, health, and absence of active commands, the process was stopped for handover. Two scheduled runs subsequently terminated with a Windows control-termination result after initially reporting healthy; the cause is not established. Later runs remained healthy during observation, and Stop released port 4780, Start succeeded, and Restart returned healthy. Remove unregistered the owned task and released the port; it was then reinstalled and started successfully. The task remained running after its initiating shell exited. Startup now requires the listener to match the running task's process before accepting health, and tests cover a competing listener and early task exit. Windows Task Scheduler's operational event log was disabled, limiting diagnosis of the unexpected terminations.

The production API read after restart reported two registered, online devices, one group, and one preset, matching the counts before handover. A headless browser loaded the production UI and confirmed the title, logo, and state API response. These are read-only device/service observations, not visual confirmation of the lamps.

## Discovery

A production scan returned one candidate while the two registered devices were online. The scanner uses the configured active interface, a calculated subnet broadcast, UDP ports 6666, 6667, and 7000, four discovery requests, source/subnet and identity checks, and deduplication by registered alias. Registered devices are not automatically excluded from the returned candidate list. A direct diagnostic returned one accepted announcement, no product mismatch, and no unverified announcement. Separate samples using the configured address and a wildcard listener each saw one known device and accepted it; no received known announcement was rejected by the product/source checks. A further address-bound capture saw packets from one registered source only, and those decoded and matched; it saw no packet from the other registered source on the discovery ports during that window. These observations do not establish whether the other lamp did not send, or whether the network or operating system did not deliver its packets. The root cause remains unresolved; lack of a discovery candidate did not prevent either registered device from appearing online.

## Capabilities and state integrity

Both registered profiles retain the physically corroborated baseline: power, RGB, native white, brightness, and relative temperature; Kelvin calibration is unknown. The interface disables power, color, white-mode, and temperature controls when no online member declares the relevant capability, while collective controls remain available when at least one member supports them. Existing per-member outcomes and simulated queue/reconnect tests cover unsupported, unavailable, partial, stale-event, and no-replay behavior. HTTP 202 remains a requested outcome, not physical confirmation.

Phase 6's exact physical restoration remains unconfirmed. The UI exposes integer brightness percentages mapped to ten-unit native steps, which can prevent exact reproduction of arbitrary native values, but the historical failed comparison did not identify the differing field. It would be incorrect to claim that quantization was the proven cause or that restoration is exact.

## Accessibility, screenshots, and tests

The retained design uses light glass surfaces, local Geist fonts, a custom logo and favicon, and responsive controls. The tested keyboard sequence opens the lazy color picker and returns focus to its trigger on Escape. The picker stays closed after reconnecting, and a lazy-load failure leaves the rest of the workspace available with a reload action. The 390 px discovery label was adjusted to stay within its button. Existing checks cover narrow/zoomed layouts and glass materials; these checks do not constitute a complete WCAG 2.2 AA audit or screen-reader certification.

The following screenshots use simulated API fixtures and were inspected: [desktop](screenshots/phase-7/simulated-desktop-1440x900.png), [tablet](screenshots/phase-7/simulated-tablet-1024x768.png), and [mobile](screenshots/phase-7/simulated-mobile-390x844.png). The mobile screenshot is a full-page image captured at a 390×844 viewport.

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm run lint` | Passed |
| `npm test` | Passed: 85 Vitest tests, 70 Node tests, fictional-key credential check, and mocked/non-mutating task checks |
| `npm run build` | Passed with the existing chunk-size advisory |
| `npm run test:e2e` | Passed: 21 Chromium scenarios against simulated API fixtures |

The real AtLogon trigger, a complete accessibility audit, the discovery root cause, and exact physical restoration remain open validation items. Physical lighting writes require separate authorization.
