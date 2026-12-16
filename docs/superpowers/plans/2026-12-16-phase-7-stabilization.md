# Phase 7 Stabilization Implementation Plan

**Goal:** Prepare the existing LumaByte MVP for reliable daily Windows use without changing its approved light Liquid Glass identity or device architecture.

**Architecture:** Retain the loopback Fastify service, existing LAN adapters, per-device queues, DPAPI credential store, and React/Ant Design frontend. Change only behavior justified by measurements or an identified defect; verify physical state using read-only operations and use simulated fixtures for lighting writes.

**Constraints:** Use portable Node 24.24.0; no global PATH changes, physical lighting writes, device resets, firewall changes, S4U tasks, command replay, new protocols, or automatic merge. Keep identities and credentials private.

## Tasks

1. Establish baseline: install locked dependencies, run the existing tests and production build, record asset sizes and inspect the largest JavaScript contributors and initial render.
2. Optimize the initial frontend: split genuinely secondary workflows, retain desktop and responsive control behavior, and compare initial, lazy, total, and gzip sizes. Run focused component and browser checks.
3. Examine lifecycle: verify task ownership, same-user DPAPI access, startup health, duplicate and occupied-port handling, graceful stop, idempotence, and reconnect/read-only behavior. Add targeted regression tests for demonstrated defects and install the task through the existing script when safe.
4. Investigate discovery using the configured interface and read-only scans. Trace announcement matching, deduplication, registered candidates, and timeout behavior; report observations separately from hypotheses.
5. Audit capabilities, command results, stale state, backup/recovery, accessibility, and responsive behavior. Fix evidenced issues without changing public contracts unnecessarily; use simulations for failure and write scenarios.
6. Run the complete requested regression suite and production read-only checks; inspect desktop, tablet, and mobile screenshots. Update README, AGENTS, plan, testing, and the Phase 7 report with measured results and limitations.
7. Review the diff and history, check for secrets, commit incremental changes, and push `phase-7-stabilization` for review without merging.
