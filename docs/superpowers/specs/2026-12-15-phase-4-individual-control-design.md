# Phase 4 — Individual Lighting Control

## Intent

Add safe, individual lamp control through the existing loopback API and the already connected `@open-tuya/local` clients. The public model keeps RGB as the color representation and exposes brightness independently, so repeated slider changes do not alter hue or saturation.

## Goals and boundaries

- Support a single registered device and power, RGB color, brightness, mode, white temperature, and native white operations.
- Use only DPs 20–24 and the existing verified profiles. Keep HSV and wire encoding inside the server adapter.
- Serialize writes per device, coalesce unsent color/brightness updates, reconcile physical state, and expose command results from `GET /api/v1/state`.
- Preserve Phase 3 CLI, storage, discovery, loopback security, and lifecycle behavior.
- Do not implement groups, presets application, the final interface, Phases 5–7 work, or replay writes after restart/reconnect.

## Approaches

1. Extend `DeviceRuntime` and its existing client. This uses the sole maintained connection, keeps event ownership with the state cache, and supports the required per-device ordering. **Selected.**
2. Create a second client just for commands. This duplicates connections and state events, conflicting with the explicit reuse requirement.
3. Add a broker or general messaging layer. This adds infrastructure beyond the simple per-device queue requested.

## Design

`POST /api/v1/commands` accepts a discriminated `action` and only `{ type: 'device', deviceId }` targets. Power writes DP20; explicit mode writes DP21; white brightness writes DP22; relative temperature writes DP23; RGB maps to DP24's 12-hex HSV wire format. Color and temperature actions select their respective mode. Brightness input is an integer percentage from 1–100 and maps to native 10–1000; power remains a separate action. Mode memories use confirmed DP values in process memory and are restored only on an explicit mode action.

Each runtime device owns one ordered queue tied to its existing client. It sends no more than one write per 150 ms, replaces obsolete unsent continuous adjustments, and always sends the last valid value. Offline commands return an `unavailable` result immediately and are never queued for reconnect. ACKs leave commands pending; a matching report or read confirms them. A timed-out write is followed by a read before at most one retry. Only allowlisted DPs 20–24 are merged from partial reports. Command outcomes and state revision are process-local; physical state is not written to JSON on each event.

The state endpoint returns recent bounded command outcomes alongside normalized devices. Public errors remain the existing `{ error: { code, message } }` shape and never include driver detail or private identity.

## Constraints and choices

Use strict TypeScript, PowerShell and portable Node 24; keep HTTP bound to `127.0.0.1`; retain DPAPI CurrentUser and the existing Task Scheduler actions. No Local Keys or private device records enter source, output, logs, or Git. After a server restart, initial reads repopulate observed state; volatile command history and per-mode memory are not replayed or persisted.
