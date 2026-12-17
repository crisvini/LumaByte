# Phase 6 — Reactive Obsidian Aero Interface Design

> Historical Phase 6 proposal. Its dark appearance requirements were superseded by the owner’s Light Mode only direction. The current product requirement is in [the design system](../../design-system.md).

## Intent

Replace the Foundation ready placeholder with LumaByte's complete, local lighting interface. Owners should be able to read confirmed lamp state, control one or many targets, and manage devices, groups, lighting presets, and favorites without exposing private device identity or credentials.

## Goals

- Build a desktop-first three-area interface that adapts at 1200 px and 768 px, with single-column use below 768 px.
- Apply the Reactive Obsidian Aero palette, local Geist fonts, restrained smoked-glass surfaces, accessible contrast, visible focus, reduced motion, and a reusable SVG `BulbVisual`.
- Integrate `/api/v1` through typed relative-URL requests. Poll visible state every two seconds, respect `bootId` and `revision`, and preserve editing drafts.
- Support `device`, `group`, temporary `selection`, and `all` targets, per-attribute mixed state, independent member results, and explicit stored preset/favorite application.
- Provide lighting controls and metadata management using existing backend routes and contracts.
- Verify with unit/component tests, Playwright, the production app at `http://localhost:4780`, and authorized physical lamp control with restoration where possible.

## Non-goals and constraints

- Do not start Phase 7 or add automation, schedules, animated scenes, PC peripheral control, OpenRGB, or remote/LAN UI access.
- Preserve existing CLI, profiles, Data Point mappings, discovery, credential storage, backend contracts, per-device clients/queues, loopback binding, and read-only startup/reconnect behavior.
- Do not add a theme switch, Tailwind, Bootstrap, Material UI, Three.js, WebGL, remote images, or unnecessary libraries.
- Never expose local IPs, internal IDs, Local Keys, credential material, raw payloads, or driver errors. Do not reset or unlink devices.
- Keep code, interface copy, and technical documentation in English.

## Approaches

1. **Build the product UI on the current API (chosen).** Add a typed web API client, focused React components, state polling, and management flows over the already implemented backend. This follows the explicit Phase 6 scope, avoids duplicating server behavior, and keeps Phase 5 contracts stable.
2. **Add a frontend state-management framework and a new backend facade.** This would add dependencies and duplicate existing target aggregation and command processing without improving the requested local UI.
3. **Build a static visual prototype first.** This would not provide the real device, group, command, and management behavior required for acceptance.

## Experience and behavior

- Desktop: navigation and target selection on the left, device/group surface in the center, contextual controls on the right. At narrower widths, compact navigation and Ant Design Drawers keep controls usable; below 768 px the page becomes a single column.
- Device bulbs use SVG and CSS only. Their light color and intensity come from confirmed state. Preview is labeled and visually separate; pending, offline, unknown, failed, and partial states have text and semantic indicators as well as color.
- Target selection never changes lamp state. A temporary multi-device selection remains request-local and is sent as `selection`; permanent groups use existing group routes.
- Control drafts remain local while the user edits. ColorPicker has alpha disabled and stays synchronized with HEX/RGB entry. Slider changes are rate-limited and the last valid value is flushed. Confirmed visuals continue to come from snapshots; HTTP 202 is shown as requested/pending until the backend reports an outcome.
- State refreshes run only while the document is visible, do not overlap, refresh on visibility return, ignore older boot/revision responses, and do not replace active drafts.
- Existing `aggregateLightingState` supplies per-attribute mixed/unknown/unavailable states. No mean color or arbitrary representative value is displayed as confirmed.
- Existing `/api/v1` routes support discovery, device registration/rename/removal, groups, preferences, presets, lighting favorites (preset records with category `favorite`), commands, health, and snapshots. The web layer must not reproduce backend validation, persistence, device queues, or discovery.

## Design system and verified APIs

- Ant Design 6.7.4 and `@ant-design/icons` 6.3.4 are installed. Use `ConfigProvider`, `theme.darkAlgorithm`, Ant Design `App` context, global design tokens, and component tokens.
- Official Ant Design documentation was consulted for [theme customization](https://ant.design/docs/react/customize-theme/), [ConfigProvider](https://ant.design/components/config-provider/), [ColorPicker](https://ant.design/components/color-picker/), and [Slider](https://ant.design/components/slider/). Use `disabledAlpha` for opaque RGB controls and Slider `onChangeComplete` for final-value delivery.
- Centralize tokens for Obsidian `#08090B`, Carbon `#121316`, Smoked Glass `#202226`, Elevated Surface `#292B30`, Graphite `#303238`, Crystal `#E4E4E7`, text `#FAFAFA` / `#A1A1AA`, and semantic Success `#30D158`, Warning `#FFD60A`, Error `#FF453A`, Information `#64D2FF`.
- Use installed local Geist and Geist Mono variable fonts. Keep effects restrained, focus visible, text contrast at least 4.5:1, functional indicators at least 3:1, and narrow-window controls at least 44 px.

## Decisions left to implementation

Use focused components and a small API/hook layer that match existing repository conventions. Use Ant Design primitives for forms, dialogs, drawers, alerts, tags, skeletons, empty states, color input, and sliders. Keep transient preview, selection, and editing state in the web client; keep persisted metadata and confirmed lamp state in the existing server.
