# Phase 7 Stabilization

**Status:** software stabilization and automated validation complete on `phase-7-stabilization`; actual AtLogon sign-out/sign-in validation is awaiting the owner. No Phase 8 is planned.

This work preserves the approved Light Mode Liquid Glass interface, existing LAN adapters, DPAPI CurrentUser store, per-device command queues, and loopback-only server. No physical lighting writes, resets, or unlink operations were performed during this stabilization.

## Windows Task Scheduler

The installed `LumaByte` task uses an AtLogon trigger with `InteractiveToken`, the portable Node.js 24 installation, and the production launcher from this existing Phase 7 worktree. Its working directory/build must remain available because the task refers to this checkout. The task configuration retains `IgnoreNew` for multiple instances, no execution time limit, and its existing three one-minute restart attempts; this work did not add restart attempts. The task was not removed or relocated.

The two previously reported unexpected task terminations ended with `LastTaskResult` `0xC000013A`. This is consistent with a control-termination outcome, but it does not identify who initiated termination or why. Task Scheduler Operational logging was disabled. Enabling it with `wevtutil` was denied, and the historical task history needed to attribute those executions was unavailable. No matching historical event evidence was found. The initiating cause therefore remains unknown; it would be unsupported to attribute it to Node.js, Task Scheduler, a user action, or a health check.

Code inspection found the manager's health polling only in the bounded `Start` path; it observes the task process and health but does not terminate a running Node process. The server handles `SIGINT` and `SIGTERM` with graceful shutdown. This is consistent with a termination signal reaching the process, but the old result does not identify its source, and there is no historical evidence that these handlers ran for the two incidents.

Current lifecycle checks confirmed that Stop released port 4780, Start brought the task-owned service up, and Restart returned it to healthy service. The task continued running after its initiating shell exited. The manager rejects a listener already occupying port 4780 and verifies the task's Node process owns the listener before accepting health. The foreign-listener safety tests confirm the unrelated process is left untouched. Startup and reconnect remain read-only.

At final read-only verification, one scheduled instance owned the single `node.exe` application process and the port 4780 listener. Its executable and command line matched the portable Node launcher and production mode. The task was Running with `LastTaskResult` `0x41301` (task currently running), its trigger was AtLogon, and its logon type was Interactive. The health endpoint reported `ok`; storage reported `ok`; the API reported two registered, online devices with known state and zero active commands. DeviceRuntime obtains credentials through its DPAPI CurrentUser reader before connecting; both devices reaching online, known state under the current account is evidence that the production task could access the protected credentials. This is a service/device read observation, not visual confirmation of either lamp.

Task Scheduler Operational logging could not be enabled from the current account due to access denial. If the owner wants additional evidence for the sign-in validation, they may enable it from Event Viewer if permitted. No password is needed in chat or repository files.

### Owner sign-out/sign-in procedure

The real AtLogon validation has **not** been performed. To perform it safely:

1. Save work in all applications. If permitted, open Event Viewer > **Applications and Services Logs** > **Microsoft** > **Windows** > **TaskScheduler** > **Operational**, then choose **Enable Log**. If Windows denies this, leave logging disabled; do not change task configuration.
2. Use Start > account/profile icon > **Sign out**. Do not choose Lock, Switch user, Restart, or Shut down.
3. Sign back into the same Windows account that owns the task and DPAPI CurrentUser credentials. Wait up to 60 seconds for startup. Do not manually start or restart LumaByte before the checks.
4. Return to this session and report that sign-in is complete. The verification will check task state and last run, the task-owned Node PID and port 4780 listener, loopback health, read-only device state, and credential-backed device connectivity. It will not send commands to the lamps.

Until those observations are collected after a real sign-in, AtLogon behavior is **awaiting owner validation**, not passed.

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
| Initial JavaScript | 909.77 kB | 715.40 kB |
| Initial JavaScript gzip | 290.18 kB | 229.38 kB |
| Total `dist/web` output | 3,247,528 bytes | 3,204,587 bytes |

The initial JavaScript decreased by 194.37 kB (about 21.4%), and gzip size decreased by 60.80 kB (about 21.0%). Final lazy chunks include ControlPanel (120.03 kB; 39.10 kB gzip), management (32.52; 10.11), discovery (3.83; 1.65), and ControlDrawer (0.35; 0.26). The initial bundle still exceeds Vite's existing 500 kB advisory because the core React, Ant Design, and shared workspace dependencies remain required on initial load. The warning threshold was not increased, and no dependency was added for optimization.

## Final automated regression

The complete existing suite passed after the final code and E2E updates:

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm run lint` | Passed |
| `npm test` | Passed: 85 Vitest tests, 70 Node tests, fictional-key DPAPI helper check, and mocked/non-mutating task-manager checks |
| `npm run build` | Passed; existing 500 kB chunk advisory remains |
| `npm run test:e2e` | Passed: 23 Chromium scenarios against simulated API fixtures |

The tests use synthetic devices for browser and command simulations. They do not issue physical lighting writes. The direct task, health, storage, and device-state checks described above are separate read-only production observations. The screenshots are simulated visual evidence. No visual confirmation of lamp output was made during this work.

## Remaining acceptance item

The stabilization code, accessibility corrections, performance work, documentation, and automated regressions are complete. Final owner approval still needs the actual sign-out/sign-in cycle and the read-only evidence listed in the procedure above. The causes of the two historical task terminations and the original one-candidate discovery incident cannot be reconstructed from unavailable historical logs; current task ownership/lifecycle and current discovery behavior were verified separately. No Phase 8 is being created.
