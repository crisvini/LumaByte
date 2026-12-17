# Light Liquid Glass Visual Direction

> This remains the current product appearance: Light Mode only. Dark Mode and theme switching are prohibited across every section and overlay.

## Intent

Refine the existing Phase 6 LumaByte workspace into a crystal-clear Light Liquid Glass experience with subtle Frutiger Aero light cues. Keep the visual balance near 70% Apple-inspired Liquid Glass, 20% Frutiger Aero, and 10% LumaByte identity while keeping the controls and supplied brand legible.

## Goals

- Use a light theme as the single default appearance for this iteration.
- Use a pearl-blue canvas, translucent white glass, graphite text, and restrained cyan/lavender ambient light; avoid saturated color washes.
- Give each surface a readable optical edge, a top reflection, and depth from the layers below it.
- Keep blur selective and provide legible light fallback surfaces.
- Preserve the current React, Ant Design, SVG/CSS, API, responsive, and lighting-control behavior.
- Keep the existing HEX, RGB, ColorPicker, brightness, temperature, presets, history, management, and discovery functions usable.
- Keep typography and status labels readable over translucent surfaces.

## Non-goals

- Do not add a theme switcher or a dark appearance in this iteration.
- Do not change backend architecture, API contracts, device communication, or persisted data.
- Do not add dependencies, remote artwork, Tailwind, WebGL, Three.js, or continuous rendering.
- Do not copy Apple's layouts or icons; use the light glass material direction in LumaByte's existing workspace.

## Approaches

1. **Replace the current palette with a light Liquid Glass theme (chosen).** Use Ant Design's light algorithm and update the shared CSS material tokens and existing component selectors. This follows the request directly and keeps one cohesive appearance.
2. **Add a light/dark theme switcher.** This introduces another interaction and requires two palettes to stay consistent; the request describes moving to light mode, so a switcher is outside this iteration.
3. **Build a separate light-themed component hierarchy.** This duplicates the existing controls and carries avoidable behavior risk for a visual change.

## Design decisions

- Use `theme.defaultAlgorithm` in the existing `ConfigProvider`; light mode is the only appearance.
- Keep the current three-column desktop layout, responsive Drawer behavior, and single-column mobile layout.
- Centralize the `#EAF2FA` / `#DFEAF5` / `#F5F9FF` canvas, glass material levels, text colors, cyan/lavender accents, ambient light, and shadows in `theme.ts` and `global.css`.
- Use 24 px selective blur, visible color beneath white glass, fine luminous edges, controlled refraction gradients, and soft blue elevation.
- Use frosted white Primary Glass near 0.42 alpha, Elevated Glass near 0.58 alpha, and pale cyan Interactive Glass near 0.38 alpha.
- Keep the SVG bulb crystalline on light surfaces; preserve confirmed RGB-driven halo color and the metallic base.
- Show the supplied square logo without a CSS-added backing panel; retain only the glass edge and reflections built into the logo image.
- Keep status colors accompanied by text/icons; maintain at least 4.5:1 contrast for regular text and visible keyboard focus.
- Capture and visually inspect simulated 1440x900, 1024x768, and 390x844 screens. Preserve the previous dark Liquid Glass captures as iteration history.

## Implementation notes

- Update `src/web/theme.ts`, the existing global stylesheet, and visual token/component tests.
- Use a failing Playwright assertion for the light color scheme and the built logo URL before changing the theme.
- Update the Phase 6 design documentation after visual inspection.
