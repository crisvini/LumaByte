# Repository instructions

- Follow `docs/lumabyte-plan.md`; implement only the currently authorized phases.
- Use native Windows, PowerShell, npm and strict TypeScript. Keep code and technical documentation in English.
- Never store or print Local Keys, cloud credentials, or session secrets in code, arguments, environment variables, logs or Git.
- Keep credential blobs and device identity data outside the repository. Use DPAPI CurrentUser.
- Do not reset, unlink, or physically change devices without explicit owner confirmation. Preserve and restore initial state when possible.
- Report real physical evidence separately from simulations; do not infer device capabilities.
- Later UI work must follow the plan's Dark Mode, Ant Design, tokens and responsive accessibility requirements.
