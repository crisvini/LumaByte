# Light Liquid Glass Visual Update Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Change the Phase 6 workspace to a minimalist light Liquid Glass appearance while preserving its current controls and behavior.

**Architecture:** Keep the existing React hierarchy, API, and responsive layout. Replace the Ant Design dark algorithm with its light algorithm, centralize light glass colors in `theme.ts` and `global.css`, and refine current selectors rather than duplicating components.

**Tech Stack:** React 19, TypeScript 6, Vite 8, Ant Design 6, CSS, Vitest, Playwright, local Geist fonts.

**Spec:** `docs/superpowers/specs/2026-12-16-light-liquid-glass-design.md`

## Global Constraints

- Keep the current `phase-6-reactive-obsidian-aero` worktree and do not merge.
- Keep the light appearance as the only theme in this iteration.
- Preserve device, group, discovery, preset, favorite, and lighting command behavior.
- Use legible light fallbacks before `backdrop-filter` rules.
- Keep keyboard focus visible, regular text contrast at least 4.5:1, 44px narrow-screen targets, and reduced-motion support.
- Capture screenshots only with the simulated API; issue no physical lighting commands.

## Review Focus

- A translucent light surface must still separate from the pearl canvas when backdrop blur is unavailable; preserve legible light fallbacks.
- The supplied logo must retain its transparent outside edge without an added background tile; inspect it on the light sidebar and check the browser image request.
- Color, HEX, RGB, brightness, and temperature controls must remain accessible and synchronized; retain existing interaction coverage.
- At 1440x900, 1024x768, and 390x844, surfaces must remain readable without horizontal overflow.

---

### Task 1: Light theme tokens and browser contract

**Files:**
- Modify: `src/web/theme.ts`
- Modify: `tests/web/theme.test.ts`
- Modify: `tests/e2e/visual-refinement.spec.ts`

**Interfaces:**
- Consumes: existing `aeroTokens`, `themeConfig`, and Playwright simulated API fixture.
- Produces: light semantic palette and assertions for `theme.defaultAlgorithm`, `color-scheme: light`, and the content-versioned `/assets/logo.png` URL.

- [x] Add failing assertions for the light algorithm, light canvas tokens, and browser color scheme.
- [x] Run the focused Vitest and Playwright assertions; confirm they fail on the dark palette.
- [x] Change `themeConfig.algorithm` to `theme.defaultAlgorithm` and update semantic and glass tokens to the light palette.
- [x] Re-run the focused tests and confirm they pass.

### Task 2: Apply light glass materials across the workspace

**Files:**
- Modify: `src/web/styles/global.css`
- Modify: `src/web/App.tsx` only if the supplied logo needs a presentation wrapper.
- Modify: `tests/e2e/visual-refinement.spec.ts`

**Interfaces:**
- Consumes: centralized light tokens and the existing app shell/card/control classes.
- Produces: light translucent shell, cards, buttons, inputs, sliders, drawers, dialogs, popovers, and legible selected/disabled/focus states.

- [x] Add browser assertions for computed light canvas, frosted sidebar/card surfaces, working logo image, and controls Drawer.
- [x] Run focused E2E assertions and confirm the current dark materials fail them.
- [x] Replace dark material values with translucent pearl, blue-tinted glass, graphite, and blue ambient tokens; retain selective blur, fallback surfaces, and responsive rules.
- [x] Inspect the logo without a CSS-added backing and check text and status contrast in the rendered screen.
- [x] Re-run focused unit and E2E assertions.

### Task 3: Capture, inspect, document, and validate

**Files:**
- Modify: `docs/design-system.md`
- Modify: `docs/phase-6-interface.md`
- Modify: `tests/e2e/visual-refinement.spec.ts`
- Create: `docs/screenshots/liquid-glass/light-desktop-1440x900.png`
- Create: `docs/screenshots/liquid-glass/light-tablet-1024x768.png`
- Create: `docs/screenshots/liquid-glass/light-mobile-390x844.png`

- [x] Capture the three light screens with the simulated API and retain previous before/dark captures.
- [x] Inspect each screenshot for Liquid Glass material, hierarchy, legibility, logo, and overflow; refine as needed.
- [x] Update the design-system and Phase 6 docs to describe the light palette and link the new images.
- [x] Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e` with the portable Node.js 24 path.
- [x] Review the branch diff and confirm backend/API and physical-device records are untouched.

---

### Follow-up: Crystal Light Liquid Glass refinement (same Phase 6)

- [x] Add failing token, slider-material, and visual-capture assertions for the refined white-glass palette.
- [x] Run the focused tests to confirm they fail on the current blue-gray surfaces and dark slider remnants.
- [x] Refine centralized tokens, ambient lighting, glass reflections/edges, controls, dialog masks, and the SVG bulb while retaining functionality.
- [x] Keep the existing `light-*` screenshots, add a new `refined-*` set, inspect all three sizes, and update visual documentation.
- [x] Run typecheck, lint, full tests, build, and full simulated E2E; review that no backend/API files changed.
