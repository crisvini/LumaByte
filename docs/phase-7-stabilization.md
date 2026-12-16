# Phase 7 Stabilization

**Status:** Phase 7 is integrated into `main` at `4c14c8d`. The Password/AtLogon production task is still running from the Phase 7 worktree; moving it to the permanent `main` checkout awaits the owner's local `Reconfigure` command. The owner previously completed Password migration and real Windows sign-out/sign-in validation from the Phase 7 worktree. The post-login service was healthy and owned by Task Scheduler in session 0. A fresh read-only status check during main-checkout preparation also confirmed task ownership, the healthy port 4780 listener, and two devices online with known state. The latest `LastTaskResult` was `2147946720` (`0x800710E0`); the likely explanation and unavailable event-history evidence are recorded below. MVP development is complete; no later phase or functionality is authorized.

This work preserves the approved Light Mode Liquid Glass interface, existing LAN adapters, DPAPI CurrentUser store, per-device command queues, and loopback-only server. No physical lighting writes, resets, or unlink operations were performed during this stabilization.

## Windows Task Scheduler

Before migration, the installed `LumaByte` task belonged to the current Windows SID, used an AtLogon trigger with `InteractiveToken`, and pointed to the production launcher in this Phase 7 worktree. Task Scheduler's running-instance `EnginePID` matched the Node process and the only port 4780 listener. The loopback health endpoint returned `ok`; a read-only `/api/v1/state` check reported two registered devices online with known state. Those online reads showed that the process could access both devices' DPAPI CurrentUser credentials. This was device/read evidence, not visual confirmation. The interactive task ran in session 1 and could show a console window.

The updated manager creates an AtLogon trigger with Password logon and Run whether user is logged on or not, under the same Windows account/profile with limited privileges. `Read-Host -AsSecureString` requests the password in the local PowerShell console, and Task Scheduler securely stores it. A temporary BSTR is zeroed immediately after registration. The manager does not use S4U and does not fall back to InteractiveToken. The task continues to run Node directly with the TypeScript production launcher; Task Scheduler's `EnginePID` is checked against the single listener on port 4780. `IgnoreNew`, no execution time limit, its three one-minute restart attempts, battery operation, and the current checkout/build path are retained. Background Stop and Restart send a fixed local named-pipe shutdown request to the Task Scheduler process ID; the server closes Fastify and device clients before the task exits. The legacy Interactive task has no pipe and uses its existing Task Scheduler stop operation during migration.

### Existing installation migration

The initial migration from the legacy InteractiveToken task to Password/AtLogon was completed from the Phase 7 worktree. The task is now running from that worktree, and Phase 7 is integrated into the permanent `main` checkout. To move the existing task to `main`, open PowerShell in the permanent checkout and run:

```powershell
.\scripts\lumabyte.ps1 -Action Reconfigure
```

The password prompt appears locally; do not send or record the password in chat, a file, an external command line, or a log. `Reconfigure` verifies task ownership, current service health, and both devices with read-only API calls before changing the task. It keeps the original task XML in memory, disables the old task, gracefully stops its Password-logon process through the management pipe, registers the new Password/AtLogon definition, starts it, then verifies the scheduler-owned process, listener ownership, health, storage, and both devices' known online state. A canceled console prompt changes nothing. If registration or post-start checks fail, it restores the original task configuration and prior running state when possible. For a saved Password task, recovery supplies the locally held account credential because Task Scheduler XML does not contain that credential. The script reports recovery instructions if Task Scheduler prevents restoration. Production data and DPAPI credentials remain in place. `Install` handles a missing task and applies the same background-only registration policy.

The owner completed the initial migration at the local PowerShell secure prompt. The corrected prompt uses `Read-Host -AsSecureString`; that migration registered the Password/AtLogon task without an InteractiveToken or S4U fallback. At that point, `Status` reported `backgroundConfigured: true` and `logonType: Password` for the Phase 7 checkout. The password was not entered into chat or stored in repository files, command arguments, environment variables, or logs.

During post-merge preparation, `Status` from `main` confirmed `taskOwned: true`, `taskState: Running`, `logonType: Password`, `taskOwnsListener: true`, `health: ok`, and two registered devices online with known state. It reports `backgroundConfigured: false` from `main` while the task action still points at the Phase 7 worktree; the `main` script includes the checkout path in that field. This is the expected pre-migration state. These checks used read-only health and state requests and did not change lighting.

The two previously reported unexpected task terminations ended with `LastTaskResult` `0xC000013A`. This is consistent with a control-termination outcome, but it does not identify who initiated termination or why. Task Scheduler Operational logging was disabled. Enabling it with `wevtutil` was denied, and the historical task history needed to attribute those executions was unavailable. No matching historical event evidence was found. The initiating cause therefore remains unknown; it would be unsupported to attribute it to Node.js, Task Scheduler, a user action, or a health check.

The current manager's health polling only verifies bounded startup/reconfiguration; it does not terminate a running Node process. Windows `SIGTERM` delivery cannot guarantee graceful Node shutdown, so background Stop/Restart now use the local named pipe described above. The existing `SIGINT`/`SIGTERM` handlers remain for other supported launch contexts. The historical task result does not identify its initiator, and no evidence shows which shutdown path ran for the two old incidents.

The previous interactive configuration had passed read-only Stop/Start/Restart checks: Stop released port 4780, Start brought up the task-owned process, and Restart returned it to healthy service. The updated manager retains these actions, rejects a listener already occupying port 4780, and checks the task's Node process against the port owner before accepting health. The foreign-listener safety tests leave unrelated processes untouched. Startup and reconnect remain read-only.

The new `Status` output reports whether the task is background-configured, its Password/AtLogon settings, whether the scheduler process owns the listener, the process session ID, loopback health, and registered/online device counts. The real sign-in validation below confirmed Password, AtLogon, background configuration, an owned listener, health `ok`, session 0, and two devices online with known state. The owner also observed that no terminal window appeared.

Task Scheduler Operational logging is disabled. The channel reports no record count or last-write time, and a read-only query found no matching task events. Therefore there is no event-history record available to attribute the latest result or prove which trigger request produced it. No attempt was made to enable the channel or change task configuration.

### Real sign-out/sign-in validation and latest task result

The owner completed a real Windows sign-out and sign-in on December 16, 2026. After signing back into the same account, LumaByte started automatically without a visible terminal and was accessible at `http://127.0.0.1:4780`. The read-only `Status` result reported:

- `backgroundConfigured: true`
- `taskState: Running`
- `trigger: AtLogon`
- `logonType: Password`
- `taskOwnsListener: true`
- `taskProcessSessionId: 0`
- `health: ok`
- `onlineDevicesWithKnownState: 2`
- `lastTaskResult: 2147946720 (0x800710E0)`

These observations confirm the task-owned process was still serving the healthy loopback application after sign-in. The two online devices are read/state evidence that the background process could use the DPAPI CurrentUser credentials; there were no lighting writes and no visual confirmation of lamp output in this login check.

Windows describes `0x800710E0` as a request refused by the operator or administrator. The current task uses `MultipleInstances: IgnoreNew`; because a Password task in session 0 can remain running across sign-out, an AtLogon trigger on the next sign-in can be rejected when that instance is already active. That duplicate-trigger rejection is the most likely source of this result and is consistent with `taskState: Running`, `taskOwnsListener: true`, and `health: ok`. Since Task Scheduler Operational history is disabled and contains no retrievable events, the exact trigger/event that set `LastTaskResult` cannot be confirmed. The code does not indicate that the current healthy process failed, and the task was left running and unchanged.

## Network discovery

The earlier production discovery result returned one candidate although both registered lamps were online. A read-only diagnostic was repeated against the active configured interface and production discovery filter without resetting devices, registering candidates, or sending lighting commands. It bound to the configured interface, sent four broadcast requests over 20 seconds, and listened on UDP ports 6666, 6667, and 7000.

In that diagnostic window the host received 19 UDP packets, 15 decoded as announcements, and multiple accepted announcements for each registered alias (three for one and four for the other). The exact production discovery scanner and candidate filter returned both registered lamps as candidates. The API state also continued to show both registered devices online with known state. No device identifiers, IP addresses, or raw packets are retained here.

The current application filtering and candidate handling therefore work for both devices, and announcements from both devices reached the host and passed validation during this diagnostic. The earlier one-candidate observation did not reproduce. Since no packet capture or scheduler history exists from the original incident, the historical transient cannot be attributed conclusively to the application, Windows networking, the router, or device announcement timing. That uncertainty is bounded to the old incident; current read-only discovery found both devices. Both registered devices remain controllable independently of candidate results.

## Accessibility and responsive review

The audit covered WCAG 2.2 A/AA rules with axe-core 4.14.1 on the initial desktop workspace, desktop controls, management drawer, discovery drawer, and mobile controls. Automated checks reported zero violations on these views. Manual checks exercised keyboard navigation through the primary controls, dialog/drawer focus cycling and return, form error states, reduced-motion settings, 200% zoom-equivalent sizing (512x384 CSS pixels), and desktop (1440x900), tablet (1024x768), and mobile (390x844) layouts.

Contrast pairs were checked against rendered theme/glass colors because automated contrast tools cannot reliably sample all translucent gradients. Measured ratios include:

| Foreground and surface | Contrast |
| --- | ---: |
| Primary text `#182536` on light canvas `#DFEAF5` | 12.70:1 |
| Secondary text `#34465C` on light canvas `#DFEAF5` | 7.91:1 |
| Secondary text `#34465C` on interactive glass `#EAF3FC` | 8.60:1 |
| Success text `#19734A` on `#E7F4EC` | 5.16:1 |
| Warning text `#805A10` on `#FFF5DE` | 5.72:1 |
| Error text `#B42318` on `#FDECEB` | 5.75:1 |
| Information text `#286A8A` on `#E8F4F8` | 5.32:1 |
| White primary-action text on `#476A96` | 5.57:1 |
| Focus indicator `#426A92` on `#DFEAF5` | 4.65:1 |
| Functional control border `#738196` on `#EAF3FC` | 3.53:1 |
| Selected slider track `#476A96` on `#EAF2FA` | 4.93:1 |

Corrections made during the audit include stronger functional control borders and slider contrast, readable semantic status colors, visible placeholder text, and 44 by 44 px favorite controls. Dialog and drawer keyboard focus is contained and wraps at both ends; closing returns focus according to the component interaction. Form validation feedback, accessible control names, and duplicate IDs were checked. The color chooser uses a native keyboard-operable color input. Reduced-motion styles suppress nonessential motion. The approved Light Mode Liquid Glass identity was preserved.

The axe audit reported zero automated violations, but that is not a formal certification. A spoken screen-reader session with NVDA or JAWS was not performed; that remains a manual review limitation. Axe also marks some glass-surface contrast nodes incomplete, which is why the representative rendered color pairs were measured separately.

The final screenshots below use simulated API fixtures. They were inspected for clipping, overflow, layout, and preservation of the approved visual identity; they are not physical lamp photographs or production device evidence:

- [Desktop, 1440x900](screenshots/phase-7/simulated-desktop-1440x900.png)
- [Tablet, 1024x768](screenshots/phase-7/simulated-tablet-1024x768.png)
- [Mobile, 390x844](screenshots/phase-7/simulated-mobile-390x844.png)

## Performance

On-demand loading was extended to the contextual control panel and drawer. Management and discovery workflows remain lazy-loaded. Replacing the Ant Design color-picker popover with the native color input removed its separate dependency chunk. Existing workflows and keyboard access remain available.

| Production build measurement | Before Phase 7 | Final Phase 7 build |
| --- | ---: | ---: |
| Initial JavaScript | 909.77 kB | 786.77 kB |
| Initial JavaScript gzip | 290.18 kB | 252.38 kB |
| Total `dist/web` output | 3,247,528 bytes | 3,203,850 bytes |

The initial JavaScript decreased by 123.00 kB (about 13.5%), and gzip size decreased by 37.80 kB (about 13.0%). The current lazy chunks include ControlPanel (49.75 kB; 16.09 kB gzip), management (32.51; 10.00), discovery (3.84; 1.65), and ControlDrawer (0.35; 0.26). The initial bundle still exceeds Vite's existing 500 kB advisory because the core React, Ant Design, and shared workspace dependencies remain required on initial load. The warning threshold was not increased, and no dependency was added for optimization.

## Final automated regression

Fresh verification for this review passed with the portable Node.js 24.24.0/npm 11.21.3 installation:

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm run lint` | Passed |
| `npm test` | Passed: 85 Vitest tests, 72 Node tests (71 passed, one platform-inapplicable skip), fictional-key DPAPI helper check, and mocked/non-mutating task-manager checks |
| `npm run build` | Passed; initial JavaScript 786.77 kB (252.38 kB gzip); existing 500 kB chunk advisory remains |
| `npm run test:e2e` | Passed: 23 Chromium scenarios against simulated API fixtures |

The tests use synthetic devices for browser and command simulations. They do not issue physical lighting writes. The direct task, health, storage, and device-state checks described above are separate read-only production observations. The screenshots are simulated visual evidence. No visual confirmation of lamp output was made during this work.

## Review status and remaining limits

The stabilization code, secure password prompt, Password migration, accessibility corrections, performance work, real sign-out/sign-in validation, and automated regressions are complete for review. The cause of the latest `0x800710E0` is most likely an ignored duplicate trigger, but cannot be proven without Task Scheduler event history. The initiators of the two earlier `0xC000013A` terminations and the original one-candidate discovery incident also cannot be reconstructed from unavailable historical logs; current task ownership/lifecycle and current discovery behavior were verified separately. No Phase 8 is being created.
