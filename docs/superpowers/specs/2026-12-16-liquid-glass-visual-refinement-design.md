# LumaByte Liquid Glass Visual Refinement — Superseded Dark Proposal

> Historical design proposal from before the owner's Light Mode decision. The current visual direction and implementation are documented in [Light Liquid Glass Visual Direction](2026-12-16-light-liquid-glass-design.md) and [Light Liquid Glass Visual Update Plan](../plans/2026-12-16-light-liquid-glass-plan.md). This earlier dark-mode proposal is retained as iteration history only.

## Intent

Refine the existing Phase 6 lighting workspace into a distinctive dark Liquid Glass experience. The visual language should make translucent, layered, polished surfaces dominant while keeping lighting controls readable and the current device, group, discovery, and management behavior intact. Use the supplied LumaByte logo in the application shell and as the browser favicon.

## Goals

- Shift the visual balance to approximately 80% Liquid Glass, 15% Obsidian, and 5% Frutiger Aero.
- Establish reusable primary, elevated, and interactive glass materials with centralized CSS variables and Ant Design tokens.
- Add restrained ambient light, internal edge highlights, reflections, depth, and selective backdrop blur with opaque fallbacks.
- Make lamp-card ambience follow confirmed online lighting color; off, unknown, offline, and unconfirmed states must not show a confirmed-color halo.
- Refine the existing SVG BulbVisual with glass, internal reflections, diffuse illumination, and a metallic base.
- Apply the material consistently to navigation, cards, controls, drawers, dialogs, popovers, inputs, buttons, ColorPicker, and sliders.
- Preserve responsive layouts and accessible keyboard, focus, contrast, reduced-motion, and touch-target behavior.
- Capture before-and-after simulated screenshots at 1440x900, 1024x768, and 390x844.

## Non-goals and anti-goals

- Do not change API contracts, backend architecture, device communication, command semantics, or persisted data.
- Do not add a light theme, dependencies, Tailwind, WebGL, Three.js, remote assets, or continuous rendering.
- Do not remove or simplify the Ant Design ColorPicker, editable HEX and RGB fields, synchronization, validation, sliders, favorites, status, or command history.
- Do not copy Apple layouts or turn the dark glass into bright white surfaces, excessive neon, or indiscriminate blur.
- Do not begin Phase 7, merge the Phase 6 branch, or run physical lamp commands.

## Constraints

- Keep React, strict TypeScript, Vite, Ant Design 6, `ConfigProvider` with `darkAlgorithm`, Ant Design `App` context, local Geist fonts, and the current Phase 6 API client.
- Use CSS variables and existing component classes; use public Ant Design APIs and reusable SVG/CSS only.
- Keep the three-column desktop layout at 1200px and above, compact drawer layout from 768px to 1199px, and single-column layout below 768px.
- Respect `prefers-reduced-motion`; preserve WCAG 2.2 AA text and functional-indicator contrast.
- Work on the existing `phase-6-reactive-obsidian-aero` worktree and preserve current branch history.

## Approaches

1. **Centralized glass tokens with focused CSS and SVG refinement (chosen).** Keep the current React structure and command flows, define the materials once in `theme.ts` and `global.css`, then apply them to existing component classes. Add a normalized confirmed-light color helper for decorative card ambience. This keeps scope visual and limits regression risk.
2. **Rebuild the React component hierarchy.** This could make every surface explicit but would touch working navigation, controls, drawers, and management flows without improving the material system enough to justify the risk.
3. **Add a visual-effects library or 3D renderer.** This would make effects easier to generate but conflicts with the no-dependency, SVG/CSS-only, performance, and accessibility constraints.

## Design decisions

- Keep the current component tree, route behavior, public contracts, and tested control interactions.
- Use tokenized translucent dark surfaces, subtle radial and diagonal highlights, soft colored edge light, and limited `backdrop-filter: blur(16px) saturate(...)` on primary and elevated surfaces.
- Provide a legible opaque gradient fallback before applying backdrop filters.
- Derive lamp-card ambient color only from known, online, powered-on normalized state; keep semantic status text and badges as the source of state meaning.
- Use the complete supplied square logo in the sidebar brand lockup and favicon; size it responsively.
- Validate layout and preserved control access in Playwright; inspect the generated screenshots rather than relying on compilation alone.

## Open implementation choices

The builder may tune opacity, highlight angles, and shadow strength against the actual rendered screenshots, provided the dark palette, clear hierarchy, restrained glow, contrast, and stated responsive behavior remain intact.
