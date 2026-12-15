# Repository instructions

- Follow `docs/lumabyte-plan.md`. Phases 0–3 are complete and Phase 3 is integrated into `main`. Phase 4 individual control is implemented on `phase-4-individual-control` and is pending review. Do not start Phase 5 or later without the owner's authorization.
- Use native Windows, PowerShell, npm, and strict TypeScript. Keep code, interface text, commits, and technical documentation in English.
- Preserve the portable Node.js 24 installation. Do not modify the global Windows PATH; use a process-local PATH when needed.
- Never store or print Local Keys, cloud credentials, session secrets, full device IDs, or machine-specific device records in code, arguments, environment variables, logs, documentation, or Git.
- Keep credential blobs and device identity data outside the repository. Protect Local Keys with DPAPI CurrentUser.
- Preserve the existing CLI, lamp profiles, Data Point mappings, LAN discovery, and credential store. Production device communication remains on the local LAN and HTTP binds only to loopback.
- Do not reset or unlink devices without authorization. When the owner authorizes a physical test session, perform its lighting commands without repeated permission requests; preserve and restore the initial state when possible.
- Report physical evidence separately from simulations. Firmware uncertainty and different cloud/LAN product identifiers do not block already corroborated capabilities.
- Do not require or run an internet-disconnection test. Internet connectivity does not change the local LAN communication architecture.
- Keep Phase 4 limited to individual lighting commands, command reconciliation, and supporting tests/documentation. Do not implement group or preset execution, Phase 5/6 work, or the final interface.
- Production HTTP must bind only to `127.0.0.1`; discovery and device communication stay on the authorized Ethernet interface. Do not add CORS, authentication, HTTPS, firewall rules, or LAN exposure.
- Startup and reconnect may read state only. Never replay commands or write lighting Data Points during Phase 4 startup/reconnect.
- Lighting writes may target only DPs 20–24 and only through the existing DeviceRuntime client. ACK is not physical confirmation; read state or accept a matching event. Read state before retrying a timeout.
- Keep development and production data separate under Local AppData. Import PoC identity records without copying DPAPI blobs or key material.
- Validate API input and return normalized public contracts only. Keep private identities, IPs, keys, raw payloads, and driver errors out of API responses and logs.
- Use the installed Task Scheduler actions through `scripts/lumabyte.ps1`; never request a Windows password in chat or store it in repository files or arguments.
- Frontend work must use Ant Design ConfigProvider with darkAlgorithm, the Reactive Obsidian Aero tokens, local Geist fonts, and responsive accessibility requirements from the plan.
