# Liquid Glass Visual Refinement Implementation Plan — Superseded Dark Iteration

> Historical plan from before the owner's Light Mode decision. The completed light implementation is tracked in [Light Liquid Glass Visual Update Plan](2026-12-16-light-liquid-glass-plan.md); this earlier dark iteration is retained for history only.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Refine the existing Phase 6 application into a responsive, accessible Liquid Glass lighting workspace without changing its functionality.

**Architecture:** Keep the React component hierarchy and existing API flows. Centralize dark glass materials in the Ant Design theme and CSS variables, derive decorative card ambience only from confirmed normalized state, and refine the existing SVG/CSS visual components.

**Tech Stack:** React 19, strict TypeScript 6, Vite 8, Ant Design 6, CSS, Vitest, Playwright, local Geist fonts.

**Spec:** `docs/superpowers/specs/2026-12-16-liquid-glass-visual-refinement-design.md`

## Global Constraints

- Preserve `ConfigProvider` with `theme.darkAlgorithm`, Ant Design `App` context, React, TypeScript, Vite, and local Geist fonts.
- Keep backend/API contracts, state persistence, discovery, and lighting command behavior unchanged.
- Use an 80% Liquid Glass, 15% Obsidian, 5% Frutiger Aero visual balance; no new dependency, Light Mode, Tailwind, WebGL, Three.js, or continuous rendering.
- Keep opaque fallbacks, text contrast at least 4.5:1, functional indicators at least 3:1, visible keyboard focus, 44px narrow-window targets, and reduced-motion support.
- Keep 3-column layout at 1200px+, drawer layout from 768px through 1199px, and single-column layout below 768px.
- Capture and inspect simulated screenshots at 1440x900, 1024x768, and 390x844; do not run physical lamp commands.

## Review Focus

- Off, unknown, and offline lamps must not show a confirmed color halo; pin with `confirmedLampColor` unit cases.
- Preview and pending states must remain visually distinct from confirmed state; pin with existing `BulbVisual` state tests and the visual Playwright scenario.
- The 390px layout and 512x384 zoom viewport must retain controls without horizontal overflow; pin with Playwright viewport assertions.
- HEX, RGB, ColorPicker, brightness, and temperature controls must remain accessible and synchronized; pin with the visual Playwright scenario plus existing controls tests.
- Browsers without backdrop-filter must retain a legible surface; define an opaque base before the feature query and assert the fallback rule in the visual test.

---

### Task 1: Glass tokens, app shell, and LumaByte brand

**Files:**
- Modify: `src/web/theme.ts`
- Modify: `src/web/styles/global.css`
- Modify: `src/web/App.tsx`
- Modify: `index.html`
- Create: `public/logo.png` (copy of the supplied workspace logo)
- Create: `tests/web/theme.test.ts`
- Create: `tests/e2e/visual-refinement.spec.ts`

**Interfaces:**
- Consumes: current `aeroTokens`, `themeConfig`, app shell classes, and `installSimulatedApi(page)`.
- Produces: glass token names in `aeroTokens` and `:root` (`glassPrimary`, `glassElevated`, `glassInteractive`, `glassBorder`, `glassHighlight`, `glassReflection`, `glassBlur`); accessible `.brand-logo`; favicon `/logo.png`.

- [x] **Step 1: Write failing theme and browser assertions.**

Add Vitest assertions for the six Liquid Glass reference values and 16px blur. Add a Playwright assertion that the LumaByte logo is present and `.app-sidebar` computes a blurred backdrop.

- [x] **Step 2: Run the targeted tests and observe failure.**

Run: `npm run test:web -- --run tests/web/theme.test.ts`
Expected: FAIL because the glass tokens do not exist.

Run: `npm run test:e2e -- --grep "liquid glass shell"`
Expected: FAIL because the current shell has no logo image or backdrop blur.

- [x] **Step 3: Implement tokens and shell material.**

Add matching centralized TypeScript/CSS variables, map Ant Design surface and focus tokens to them, add restrained background lighting and a shared glass surface treatment for sidebar and large panels, provide a solid fallback before `@supports (backdrop-filter: blur(1px))`, use the supplied logo in the responsive sidebar lockup, and set the favicon link.

- [x] **Step 4: Re-run the task tests.**

Run: `npm run test:web -- --run tests/web/theme.test.ts`
Expected: PASS.

Run: `npm run test:e2e -- --grep "liquid glass shell"`
Expected: PASS with the logo accessible and a computed backdrop blur.

### Task 2: State-aware lamp cards and glass BulbVisual

**Files:**
- Modify: `src/web/lighting.ts`
- Modify: `src/web/components/DeviceCard.tsx`
- Modify: `src/web/components/BulbVisual.tsx`
- Modify: `src/web/styles/global.css`
- Modify: `tests/web/lighting.test.ts`
- Modify: `tests/web/bulb-visual.test.tsx`
- Create: `tests/web/device-card.test.tsx`

**Interfaces:**
- Consumes: normalized `LightingState`, `DeviceAvailability`, and existing `BulbVisual` props.
- Produces: `confirmedLampColor(state, availability): string | null`; `--lamp-ambient` custom property on each device card.

- [x] **Step 1: Write failing color derivation tests.**

Assert color mode returns the normalized RGB triplet, white mode maps relative temperature 0 to `rgb(255 190 120)` and 1000 to `rgb(207 225 255)`, and off, unknown, and offline states return `null`.

- [x] **Step 2: Run the focused unit test and observe failure.**

Run: `npm run test:web -- --run tests/web/lighting.test.ts`
Expected: FAIL because `confirmedLampColor` is not defined.

- [x] **Step 3: Implement confirmed-color derivation and card styling.**

Use the helper in both `DeviceCard` and `BulbVisual`; set `--lamp-ambient` only from confirmed state. Add elevated glass reflection, internal edge light, a color-derived soft card halo, and visibly distinct offline/pending/preview modifiers. Refine the bulb's SVG gradients and reflections while preserving its state labels and neutral appearance when inactive.

- [x] **Step 4: Re-run focused component tests.**

Run: `npm run test:web -- --run tests/web/lighting.test.ts tests/web/bulb-visual.test.tsx`
Expected: PASS; all existing neutral, preview, pending, and confirmed-state assertions remain valid.

### Task 3: Interactive glass controls, drawers, and dialogs

**Files:**
- Modify: `src/web/styles/global.css`
- Modify: `src/web/components/ControlPanel.tsx`
- Modify: `src/web/App.tsx`
- Modify: `src/web/components/ManagementDialogs.tsx`
- Modify: `src/web/components/DiscoveryDrawer.tsx`
- Modify: `tests/e2e/visual-refinement.spec.ts`

**Interfaces:**
- Consumes: existing `.control-panel`, `.target-summary`, management, drawer, and Ant Design control classes.
- Produces: unified interactive glass treatments for buttons, inputs, selects, ColorPicker, HEX/RGB fields, sliders, command feedback, popovers, drawers, and dialogs, using Ant Design semantic `classNames` hooks for drawer/modal surfaces.

- [x] **Step 1: Add failing Playwright assertions for controls and responsive materials.**

Assert a blurred control panel at desktop, a blurred drawer at 1024px and 390px, access to the alpha-disabled ColorPicker, editable HEX and RGB fields, brightness and relative-temperature sliders, and no horizontal overflow at the requested sizes plus 512x384.

- [x] **Step 2: Run the targeted test and observe failure.**

Run: `npm run test:e2e -- --grep "Liquid Glass controls"`
Expected: FAIL on the missing control/drawer material.

- [x] **Step 3: Implement interactive glass states.**

Style existing control surfaces with tactile translucent fills, restrained reflections, hover/pressed/focus/disabled states, clear sliders and thumbs, soft separators, and opaque fallbacks. Apply `ariaLabelForHandle` to both existing sliders so their focusable slider handles expose the labels the existing markup intends to provide. Keep existing Ant Design controls, minimum touch sizes, keyboard behavior, and reduced-motion rules.

- [x] **Step 4: Re-run the targeted Playwright test.**

Run: `npm run test:e2e -- --grep "Liquid Glass controls"`
Expected: PASS at desktop, tablet, mobile, and zoom viewport; fields and sliders remain accessible.

### Task 4: Screenshot comparison, documentation, and final validation

**Files:**
- Modify: `docs/design-system.md`
- Modify: `docs/phase-6-interface.md`
- Create: `docs/screenshots/liquid-glass/before-desktop-1440x900.png`
- Create: `docs/screenshots/liquid-glass/before-tablet-1024x768.png`
- Create: `docs/screenshots/liquid-glass/before-mobile-390x844.png`
- Create: `docs/screenshots/liquid-glass/after-desktop-1440x900.png`
- Create: `docs/screenshots/liquid-glass/after-tablet-1024x768.png`
- Create: `docs/screenshots/liquid-glass/after-mobile-390x844.png`

- [x] **Step 1: Preserve the existing baseline screenshots.**

Copy the three committed Phase 6 simulated screenshots to the `before-*` paths before running the updated E2E suite.

- [x] **Step 2: Capture the three post-refinement screenshots and inspect them.**

Use the simulated API fixture and Playwright at 1440x900, 1024x768, and 390x844. Save to the `after-*` paths. Compare depth, translucency, highlights, lamp halos, control hierarchy, readability, and overflow.

- [x] **Step 3: Update visual documentation.**

Document the 80/15/5 material balance, token roles, opaque fallbacks, responsive behavior, accessibility, logo, and screenshot paths. Keep physical-device evidence unchanged and label new screenshots as simulations.

- [x] **Step 4: Run the requested full checks.**

Run: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e`.
Expected: all exit 0; E2E retains the existing simulated command, management, privacy, and overflow coverage and captures the new screenshots.

- [x] **Step 5: Review the final diff and branch state.**

Confirm only Phase 6 frontend, visual docs, and screenshots changed; no backend, API contract, credentials, or device identity data changed.
