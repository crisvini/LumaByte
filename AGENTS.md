# Repository instructions

- Follow `docs/lumabyte-plan.md`. Phases 0–6 are integrated into `main`; Phase 7 stabilization is in final review on the existing `phase-7-stabilization` branch and worktree. Do not create another branch/worktree, modify `main` directly, merge automatically, or create Phase 8.
- Preserve all existing Phase 7 changes and the installed Windows task. Do not remove or relocate that task. Do not automatically sign out, reboot, shut down, or interrupt the owner's session. The real AtLogon sign-in validation is owner-run; report it as pending until post-login evidence is collected.
- Use native Windows, PowerShell, npm, and strict TypeScript. Keep code, interface text, commits, and technical documentation in English.
- Preserve the portable Node.js 24 installation. Do not modify the global Windows PATH; use a process-local PATH when needed.
- Never store or print Local Keys, cloud credentials, session secrets, full physical device IDs, or machine-specific device records in code, arguments, environment variables, logs, documentation, screenshots, build output, or Git. Public application UUIDs are normalized API identifiers.
- Keep credential blobs and device identity data outside the repository. Protect Local Keys with DPAPI CurrentUser.
- Preserve the existing CLI, lamp profiles, Data Point mappings, LAN discovery, credential store, backend contracts, and Phase 5 command behavior. Production device communication stays on the local LAN and HTTP binds only to loopback.
- Do not reset or unlink devices without authorization. For this Phase 7 finalization, no physical lighting writes are authorized. Report physical evidence separately from simulations, distinguishing device read/event confirmation from visual confirmation.
- Do not require or run an internet-disconnection test. Internet connectivity does not change the local LAN communication architecture.
- Production HTTP must bind only to `127.0.0.1`; discovery and device communication stay on the authorized Ethernet interface. Do not add CORS, authentication, HTTPS, firewall rules, or LAN exposure.
- Startup and reconnect may read state only. Never replay commands or write lighting Data Points during startup/reconnect.
- Individual and collective commands must use the existing per-device runtime clients and ordered queues. Preserve rate limits, coalescing, reconciliation, independent member outcomes, and bounded history without evicting active commands. Never defer commands for an offline lamp.
- Keep development and production data separate under Local AppData. Import PoC identity records without copying DPAPI blobs or key material.
- Validate API input and return normalized public contracts only. Keep private identities, IPs, keys, raw payloads, and driver errors out of API responses and logs.
- Use the installed Task Scheduler actions through `scripts/lumabyte.ps1`; never request a Windows password in chat or store it in repository files or arguments. Do not terminate an unrelated process occupying port 4780.
- Preserve the approved Light Mode Liquid Glass identity, pearl-blue background, logo, favicon, browser title, discovery panel, scrollbars, local Geist fonts, and responsive accessibility requirements in the plan. Use Ant Design ConfigProvider with the light theme. Do not redesign the interface or add dark mode/theme switching.
