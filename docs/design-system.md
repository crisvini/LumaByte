# Reactive Obsidian Aero Design System

Reactive Obsidian Aero combines a restrained liquid-glass depth, contemporary Frutiger Aero light reflections, and an obsidian monochrome structure. The interface has a LumaByte identity and does not copy another product's layout. Dark Mode is the only theme.

## Centralized tokens

`src/web/theme.ts` is the source for palette and Ant Design theme tokens. Use these values through `aeroTokens` instead of introducing local color variants.

| Token | Value | Use |
| --- | --- | --- |
| Obsidian | `#08090B` | Main application canvas |
| Carbon | `#121316` | Deep cards and input surfaces |
| Smoked Glass | `#202226` | Control panels and cards |
| Elevated Surface | `#292B30` | Raised cards and layered surfaces |
| Graphite | `#303238` | Borders and outlines |
| Crystal | `#E4E4E7` | Primary interactive accent |
| Primary Text | `#FAFAFA` | High-emphasis text |
| Secondary Text | `#A1A1AA` | Supporting text and labels |
| Success | `#30D158` | Confirmed healthy/online state, with text/icon |
| Warning | `#FFD60A` | Mixed or partial state, with text/icon |
| Error | `#FF453A` | Failure/offline state, with text/icon |
| Information | `#64D2FF` | Informational feedback |

## Ant Design integration

The application wraps its UI in Ant Design `ConfigProvider` with `theme.darkAlgorithm` and the `App` context. The shared design tokens set base/container/elevated surfaces, text, borders, semantic colors, Geist font families, 44 px controls, and 14 px control radii. Button, Card, Input, and Select component tokens align their height, surface, and corner treatments. Component APIs remain Ant Design 6.7.4 public APIs.

Color selection uses `ColorPicker` with `disabledAlpha`, a HEX `Input`, and three RGB `InputNumber` fields. The preview synchronizes across those views, while the displayed confirmed color remains sourced from the device snapshot. `Slider` handles brightness and relative temperature; matching numeric inputs provide a keyboard-accessible alternative. Relative temperature is 0–1000 and is never labeled in Kelvin.

## Typography and materials

Geist Variable and Geist Mono Variable load from local WOFF2 package assets. Geist is used for interface text; Geist Mono is used for RGB, HEX, and technical values. The shell uses opaque graphite surfaces first, with selective smoked-glass layering, a fine inner highlight, and soft shadow. Blur and gradients stay limited to surfaces where they clarify depth. There is no continuous rendering, remote imagery, WebGL, or 3D library.

The SVG `BulbVisual` is reusable and CSS-driven. It includes a glass envelope, internal illumination, metallic base, and specular highlight. Its light color and intensity derive from confirmed RGB/brightness state; it is neutral when off, offline, or unknown. Preview and pending use separate outlines/badges and do not replace confirmed state. Text labels, numeric values, and semantic tags provide meaning independently of color.

## Layout and interaction

| Viewport | Layout |
| --- | --- |
| 1200 px and wider | Navigation, device/group content, and a contextual control column |
| 768–1199 px | Compact two-column workspace; controls open in a Drawer |
| Below 768 px | Single-column cards, compact two-row navigation, and control Drawer |

The UI uses an 8 px spacing rhythm, restrained 1 px borders, layered 12–24 px card radii, and short state transitions. `prefers-reduced-motion` disables nonessential transitions and smooth scrolling. Narrow-window actions have touch-sized targets; inputs and sliders also expose labels and keyboard alternatives. Focus is visible, command results use live feedback, and offline/unknown/mixed/partial states have text labels and semantic Ant Design statuses. Horizontal overflow is checked in Playwright, including a 512×384 CSS viewport representing 200% zoom on a 1024×768 display.

## Accessibility and state truth

The application uses semantic buttons, labels, native keyboard support, and Ant Design accessibility behavior. Color is never the only indication of device availability or command outcome. The state shown on device cards and confirmed-value labels comes from the latest accepted `(bootId, revision)` snapshot. Local edits are marked Preview; command acceptance is Requested; pending device results remain Pending. Only a matching normalized state or device event changes the visual confirmed value.

The design intentionally keeps contrast-bearing text and controls on dark opaque surfaces. Decorative glass edges are not relied on as status indicators. The semantic palette and focus outline are centralized alongside component tokens, so future accessibility adjustments do not fork individual component colors.

The centralized token pairs were checked with the WCAG relative-luminance contrast formula:

| Foreground | Background | Ratio | Minimum |
| --- | --- | ---: | ---: |
| Primary text `#FAFAFA` | Obsidian `#08090B` | 19.08:1 | 4.5:1 |
| Secondary text `#A1A1AA` | Graphite `#303238` | 5.00:1 | 4.5:1 |
| Focus outline `#8E929E` | Graphite `#303238` | 4.12:1 | 3:1 |
| Success `#30D158` | Smoked Glass `#202226` | 7.88:1 | 4.5:1 |
| Warning `#FFD60A` | Smoked Glass `#202226` | 11.28:1 | 4.5:1 |
| Error `#FF453A` | Smoked Glass `#202226` | 4.68:1 | 4.5:1 |
| Information `#64D2FF` | Smoked Glass `#202226` | 9.26:1 | 4.5:1 |

## Official references

- [Ant Design theme customization](https://ant.design/docs/react/customize-theme/)
- [ConfigProvider](https://ant.design/components/config-provider/)
- [ColorPicker](https://ant.design/components/color-picker/)
- [Slider](https://ant.design/components/slider/)
- [Drawer](https://ant.design/components/drawer/)
