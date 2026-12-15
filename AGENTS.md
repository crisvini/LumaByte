# Repository instructions

- Follow `docs/lumabyte-plan.md`. Phase 0 and Phase 1 are complete and approved; implement only the currently authorized Phase 2 foundation.
- Use native Windows, PowerShell, npm, and strict TypeScript. Keep code, interface text, commits, and technical documentation in English.
- Preserve the portable Node.js 24 installation. Do not modify the global Windows PATH; use a process-local PATH when needed.
- Never store or print Local Keys, cloud credentials, session secrets, full device IDs, or machine-specific device records in code, arguments, environment variables, logs, documentation, or Git.
- Keep credential blobs and device identity data outside the repository. Protect Local Keys with DPAPI CurrentUser.
- Preserve the existing CLI, lamp profiles, Data Point mappings, LAN discovery, and credential store. Production device communication remains on the local LAN and HTTP binds only to loopback.
- Do not reset or unlink devices without authorization. When the owner authorizes a physical test session, perform its lighting commands without repeated permission requests; preserve and restore the initial state when possible.
- Report physical evidence separately from simulations. Firmware uncertainty and different cloud/LAN product identifiers do not block already corroborated capabilities.
- Do not require or run an internet-disconnection test. Internet connectivity does not change the local LAN communication architecture.
- Keep Phase 2 limited to project foundation. Do not start Phase 3 API, persistence, or device-control implementation.
- Frontend work must use Ant Design ConfigProvider with darkAlgorithm, the Reactive Obsidian Aero tokens, local Geist fonts, and responsive accessibility requirements from the plan.
