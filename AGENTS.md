# Repository instructions

- Follow `docs/lumabyte-plan.md`; implement only the currently authorized phases.
- Use native Windows, PowerShell, npm and strict TypeScript. Keep code and technical documentation in English.
- Never store or print Local Keys, cloud credentials, or session secrets in code, arguments, environment variables, logs or Git.
- Keep credential blobs and device identity data outside the repository. Use DPAPI CurrentUser.
- Do not reset or unlink devices without authorization. When the owner authorizes a test session, perform its lighting commands without repeated permission requests; preserve and restore initial state when possible.
- Prefer direct progress and physical verification; report physical evidence separately from simulations and avoid blocking on unknown firmware or distinct cloud/LAN product identifiers.
- Later UI work must follow the plan's Dark Mode, Ant Design, tokens and responsive accessibility requirements.
