# Repository instructions

- Follow `docs/lumabyte-plan.md`. Phases 0–4 are complete and integrated into `main`. Phase 5 collective lighting control is implemented on `phase-5-collective-control` and pending review. Do not start Phase 6 or later without the owner's authorization.
- Use native Windows, PowerShell, npm, and strict TypeScript. Keep code, interface text, commits, and technical documentation in English.
- Preserve the portable Node.js 24 installation. Do not modify the global Windows PATH; use a process-local PATH when needed.
- Never store or print Local Keys, cloud credentials, session secrets, full physical device IDs, or machine-specific device records in code, arguments, environment variables, logs, documentation, or Git. Public application UUIDs are normalized API identifiers.
- Keep credential blobs and device identity data outside the repository. Protect Local Keys with DPAPI CurrentUser.
- Preserve the existing CLI, lamp profiles, Data Point mappings, LAN discovery, and credential store. Production device communication remains on the local LAN and HTTP binds only to loopback.
- Do not reset or unlink devices without authorization. When the owner authorizes a physical test session, perform its lighting commands without repeated permission requests; preserve and restore the initial state when possible.
- Report physical evidence separately from simulations. Distinguish device read/event confirmation from visual confirmation. Firmware uncertainty and different cloud/LAN product identifiers do not block already corroborated capabilities.
- Do not require or run an internet-disconnection test. Internet connectivity does not change the local LAN communication architecture.
- Keep Phase 5 limited to collective targets, per-member command results, mixed-state aggregation, group integrity, explicit preset/favorite application, and tests/documentation. Do not implement the final interface, Phase 6, or later work.
- Production HTTP must bind only to `127.0.0.1`; discovery and device communication stay on the authorized Ethernet interface. Do not add CORS, authentication, HTTPS, firewall rules, or LAN exposure.
- Startup and reconnect may read state only. Never replay commands or write lighting Data Points during startup/reconnect.
- Individual and collective commands must use the existing per-device runtime clients and ordered queues. Preserve rate limits, coalescing, reconciliation, independent member outcomes, and bounded history without evicting active commands. Never defer commands for an offline lamp.
- Keep development and production data separate under Local AppData. Import PoC identity records without copying DPAPI blobs or key material.
- Validate API input and return normalized public contracts only. Keep private identities, IPs, keys, raw payloads, and driver errors out of API responses and logs.
- Use the installed Task Scheduler actions through `scripts/lumabyte.ps1`; never request a Windows password in chat or store it in repository files or arguments.
- Frontend work must use Ant Design ConfigProvider with darkAlgorithm, the Reactive Obsidian Aero tokens, local Geist fonts, and responsive accessibility requirements from the plan. Do not start frontend work until Phase 6 is authorized.
