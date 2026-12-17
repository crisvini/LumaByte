# LumaByte Liquid Glass Design System

Dark Mode is the only approved appearance for LumaByte. Lamps, peripherals, and mixed groups share the existing LumaByte identity, including its colors, Geist typography, glass surfaces, borders, spacing, and component styling. The application has one appearance across all views and system preferences.

## Centralized tokens

Keep the shared palette and Ant Design tokens in `src/web/theme.ts`, with material, spacing, scrollbar, and responsive rules in `src/web/styles/global.css`. Use `aeroTokens`, Ant Design design and component tokens, and the existing CSS variables for all views.

The Stage 0 checkout still renders the Phase 6 appearance. Use `src/web/theme.ts` and `src/web/styles/global.css` at `ac2aead` as the existing dark color and surface reference. Preserve the current components, layout, spacing, border geometry, and interaction patterns when applying those shared dark tokens. Keep one palette and the existing material treatments. Stage 4 applies the dark-only setup and Stage 5 carries the same styling into mixed groups. [Eight-stage roadmap](research/mancer-ghoul-mk2-implementation-plan.md#15-eight-stage-implementation-roadmap)

| Token roles | Use |
| --- | --- |
| Obsidian, Carbon, Smoked Glass, Elevated Surface | Application canvas and backing, card, and overlay surfaces |
| Graphite, Crystal | Borders and primary accent |
| Primary Text, Secondary Text, Focus | Readable text, labels, and visible keyboard focus |
| Success, Warning, Error, Information | Semantic feedback paired with a text label or icon |

## Ant Design integration

Use the application-wide Ant Design `ConfigProvider` with `theme.darkAlgorithm` and the existing `App` context. Keep Ant Design 6.7.4 public APIs, Geist font families, existing control heights and corner treatments, and the shared component tokens for `Button`, `Card`, `Input`, and `Select`. Reuse outlined icons from `@ant-design/icons` for actions and status cues. Use `UsbOutlined` where a peripheral needs a device-type icon. Decorative icons are hidden from assistive technology, and icon-only actions have accessible names.

Preserve the lamp controls, including editable HEX/RGB and confirmed-state display. `Slider` and numeric fields remain available for lamp brightness and relative temperature. Relative temperature stays on the 0–1000 scale, with no Kelvin label.

## Typography and materials

Keep local Geist Variable WOFF2 for interface text and local Geist Mono Variable WOFF2 for HEX, RGB, and technical values. Reuse the existing surface hierarchy, frosted glass, fallback surfaces, shadows, edge treatments, and interaction states. Preserve the logo, favicon, browser title, and discovery panel. Keep the sidebar scrollbar gutter and the inset scrollbars in the outer controls frames, with the existing rounded thumbs and hidden arrow buttons. Keep the interface CSS-driven and its assets local.

Preserve the CSS-driven SVG `BulbVisual`, including its glass envelope, internal illumination, metallic base, and specular highlight. Confirmed RGB and brightness drive the bulb's color and intensity. Off, offline, and unknown lamps stay neutral. Preview and pending states have separate indicators. New peripheral surfaces use the same material and interaction tokens as lamp and group surfaces.

## Peripheral and mixed-group interface

- Add Peripherals within the existing navigation. Reuse the device and group card layout with `Card`, `Button`, and `Tag` or `Badge` for the keyboard alias, model, connection, capabilities, and last result. Use the existing `Drawer`, `Form`, and `Input` patterns for registration and renaming.
- Use the existing contextual controls column and Controls Drawer. Use `ColorPicker` with `disabledAlpha`, a HEX `Input`, and three RGB `InputNumber` fields for keyboard color. Keep the editable preview, favorite colors, RGB presets, and the explicit **Apply temporary color** action within the same control styling.
- Extend the group editor and group cards with typed lamp and keyboard members. Show shared RGB and each member's outcome in the existing card and status styles. Link to a keyboard's individual effect settings from its row when those controls are qualified. Group color actions leave effect selection to each keyboard's individual controls.

## Layout and interaction

| Viewport | Layout |
| --- | --- |
| 1200 px and wider | Navigation, device/group/peripheral content, and a contextual control column |
| 768–1199 px | Compact two-column workspace with controls in a Drawer |
| Below 768 px | Single-column cards, compact two-row navigation, and a Controls Drawer |

Preserve the 8 px spacing rhythm, restrained 1 px borders, 12–24 px card radii, visual hierarchy, and short state transitions. Keep 44 px touch targets on narrow windows, visible focus, labeled inputs and keyboard alternatives, drawer and dialog focus return, and live command feedback. Honor `prefers-reduced-motion` and support 200% zoom, including the existing 512×384 CSS viewport check for horizontal overflow.

## Accessibility and state truth

Use semantic controls and text labels for status and outcomes. State comes from the latest accepted `(bootId, revision)` snapshot. Local edits are Preview, accepted commands are Requested, and work in progress is Pending. A lamp is confirmed by a matching state read or device event. Keyboard acknowledgement means the required replies arrived and were validated. Show the keyboard's observed color separately and leave it unknown when there is no observation. Mixed groups show independent member results and partial failures.

Verify WCAG 2.2 AA on the composed dark surfaces, including glass and fallback variants. Common text needs at least 4.5:1 contrast and functional indicators at least 3:1. Preserve the centralized focus and semantic tokens, and verify desktop, mobile, keyboard, and reduced-motion behavior with the existing accessibility checks.

## Official references

- [Ant Design theme customization](https://ant.design/docs/react/customize-theme/)
- [ConfigProvider](https://ant.design/components/config-provider/)
- [ColorPicker](https://ant.design/components/color-picker/)
- [Slider](https://ant.design/components/slider/)
- [Drawer](https://ant.design/components/drawer/)
