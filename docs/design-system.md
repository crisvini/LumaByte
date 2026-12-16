# LumaByte Liquid Glass Design System

LumaByte uses a light, minimalist Liquid Glass appearance: a pearl canvas, translucent blue-tinted surfaces, graphite text, and visible blue, lavender, and warm ambient reflections beneath the glass. Light mode is the only theme in this iteration.

## Centralized tokens

`src/web/theme.ts` is the source for palette and Ant Design theme tokens. Use these values through `aeroTokens` instead of introducing local color variants.

| Token | Value | Use |
| --- | --- | --- |
| Canvas | `#EAF2FA` | Pearl-blue application canvas |
| Carbon | `#DFEAF5` | Soft backing surfaces and skeletons |
| Smoked Glass | `#F5F9FF` | Muted surface fallback |
| Elevated Surface | `#FFFFFF` | Raised controls and cards |
| Graphite | `#C5D5E7` | Cool-gray borders |
| Crystal | `#70B9F0` | Primary blue accent |
| Primary Text | `#182536` | High-emphasis text |
| Secondary Text | `#34465C` | Supporting text and labels |
| Success | `#19734A` | Confirmed healthy/online state, with text/icon |
| Warning | `#805A10` | Mixed or partial state, with text/icon |
| Error | `#B42318` | Failure/offline state, with text/icon |
| Information | `#286A8A` | Informational feedback |
| Primary Glass | `rgba(255, 255, 255, 0.42)` | Sidebar, control column, overview panel |
| Elevated Glass | `rgba(255, 255, 255, 0.58)` | Device cards, controls, drawers, dialogs, popovers |
| Interactive Glass | `rgba(235, 245, 255, 0.38)` | Buttons, inputs, selectors, toggles |
| Glass Border | `rgba(112, 153, 196, 0.22)` | Shared cool translucent edge |
| Glass Highlight | `rgba(255, 255, 255, 0.86)` | Interaction and selected-state highlight |
| Glass Reflection | `rgba(255, 255, 255, 0.48)` | Soft inset edge and control reflection |
| Glass Refraction | `rgba(112, 185, 240, 0.10)` | Blue light passing through raised surfaces |
| Lavender Reflection | `rgba(169, 160, 255, 0.06)` | Restrained cool-spectrum surface reflection |
| Glass Blur | `24px` | Primary and elevated backdrop treatment |
| Glass Saturation | `145%` | Raises color detail behind translucent panels |
| Ambient Cyan / Violet / Warm | `0.12 / 0.08 / 0.07` alpha | Diffuse background light; kept below foreground contrast |

CSS also centralizes saturation, ambient colors, surface shadows, and inset-edge lighting in `:root` in `src/web/styles/global.css`. Component rules consume these values instead of defining another material palette. Ambient layers use the same CSS variables as the panels, so reducing background color does not change the translucency or contrast of the glass.

## Ant Design integration

The application wraps its UI in Ant Design `ConfigProvider` with `theme.defaultAlgorithm` and the `App` context. Shared tokens set the pearl canvas, translucent container and elevated surfaces, graphite text, cool borders, semantic colors, Geist font families, 44 px controls, and 14 px control radii. Button, Card, Input, and Select component tokens align their height, surface, and corner treatments. Component APIs remain Ant Design 6.7.4 public APIs.

Color selection uses `ColorPicker` with `disabledAlpha`, a HEX `Input`, and three RGB `InputNumber` fields. The preview synchronizes across those views, while the displayed confirmed color remains sourced from the device snapshot. `Slider` handles brightness and relative temperature; matching numeric inputs provide a keyboard-accessible alternative. Relative temperature is 0–1000 and is never labeled in Kelvin.

## Typography and materials

Geist Variable and Geist Mono Variable load from local WOFF2 package assets. Geist is used for interface text; Geist Mono is used for RGB, HEX, and technical values. Primary surfaces use translucent frosted glass with selective backdrop blur, cool ambient gradients, fine inner edges, and soft blue-gray shadows. Elevated surfaces add upper reflections and separate edge light. Interactive surfaces use lower opacity and tactile pressed, hover, focus, and disabled states. Legible light fallback layers precede the `backdrop-filter` feature rules. The supplied logo keeps its original transparent boundary and built-in glass mark on the sidebar. There is no continuous rendering, remote imagery, WebGL, or 3D library.

The SVG `BulbVisual` is reusable and CSS-driven. It includes a glass envelope, internal illumination, metallic base, and specular highlight. Its light color and intensity derive from confirmed RGB/brightness state; it is neutral when off, offline, or unknown. Preview and pending use separate outlines/badges and do not replace confirmed state. Text labels, numeric values, and semantic tags provide meaning independently of color. The sidebar reserves an inset thin scrollbar gutter. The desktop control column and responsive Controls Drawer place their scrollbars in the outer frame beside the control card, with room at both ends. Chromium uses the rounded glass thumb without arrow buttons.

## Layout and interaction

| Viewport | Layout |
| --- | --- |
| 1200 px and wider | Navigation, device/group content, and a contextual control column |
| 768–1199 px | Compact two-column workspace; controls open in a Drawer |
| Below 768 px | Single-column cards, compact two-row navigation, and control Drawer |

The UI uses an 8 px spacing rhythm, restrained 1 px borders, layered 12–24 px card radii, and short state transitions. `prefers-reduced-motion` disables nonessential transitions and smooth scrolling. Narrow-window actions have touch-sized targets; inputs and sliders also expose labels and keyboard alternatives. Focus is visible, command results use live feedback, and offline/unknown/mixed/partial states have text labels and semantic Ant Design statuses. Horizontal overflow is checked in Playwright, including a 512×384 CSS viewport representing 200% zoom on a 1024×768 display.

## Accessibility and state truth

The application uses semantic buttons, labels, native keyboard support, and Ant Design accessibility behavior. Color is never the only indication of device availability or command outcome. The state shown on device cards and confirmed-value labels comes from the latest accepted `(bootId, revision)` snapshot. Local edits are marked Preview; command acceptance is Requested; pending device results remain Pending. Only a matching normalized state or device event changes the visual confirmed value.

The design keeps contrast-bearing text dark on pearl and frosted surfaces. Decorative glass edges are not relied on as status indicators. The semantic palette and focus outline are centralized alongside component tokens, so accessibility adjustments do not fork individual component colors.

These light-theme token pairs were checked with the WCAG relative-luminance contrast formula; decorative glass edges and highlights are not used as status indicators:

| Foreground | Background | Ratio | Minimum |
| --- | --- | ---: | ---: |
| Primary text `#182536` | Canvas `#EAF2FA` | 13.69:1 | 4.5:1 |
| Secondary text `#34465C` | Canvas `#EAF2FA` | 8.54:1 | 4.5:1 |
| Focus outline `#426A92` | Canvas `#EAF2FA` | 5.01:1 | 3:1 |
| Success `#19734A` | Frosted surface `#F5F9FF` | 5.53:1 | 4.5:1 |
| Warning `#805A10` | Frosted surface `#F5F9FF` | 5.87:1 | 4.5:1 |
| Error `#B42318` | Frosted surface `#F5F9FF` | 6.22:1 | 4.5:1 |
| Information `#286A8A` | Frosted surface `#F5F9FF` | 5.65:1 | 4.5:1 |
| White button text `#FFFFFF` | Primary blue `#476A96` | 5.57:1 | 4.5:1 |

## Official references

- [Ant Design theme customization](https://ant.design/docs/react/customize-theme/)
- [ConfigProvider](https://ant.design/components/config-provider/)
- [ColorPicker](https://ant.design/components/color-picker/)
- [Slider](https://ant.design/components/slider/)
- [Drawer](https://ant.design/components/drawer/)
