# UniTools Kit design system

The M2-01B implementation is ready for engineering review and explicit product-owner visual acceptance. UniTools Kit remains the temporary product name. The application uses compact neutral surfaces, subtle borders, semantic status colors, and Poppins in place of the previously proposed Geist.

## Typography

Poppins upright weights 400, 500, and 600 are self-hosted Latin WOFF2 subsets from the official Google Fonts distribution, version 24. Next.js loads the files through `next/font/local` with Arial and system sans-serif fallbacks. The assets and license are committed so both builds and runtime work without an external font host.

| Weight | Google Fonts source file |
| --- | --- |
| 400 | [pxiEyp8kv8JHgFVrJJfecg.woff2](https://fonts.gstatic.com/s/poppins/v24/pxiEyp8kv8JHgFVrJJfecg.woff2) |
| 500 | [pxiByp8kv8JHgFVrLGT9Z1xlFQ.woff2](https://fonts.gstatic.com/s/poppins/v24/pxiByp8kv8JHgFVrLGT9Z1xlFQ.woff2) |
| 600 | [pxiByp8kv8JHgFVrLEj6Z1xlFQ.woff2](https://fonts.gstatic.com/s/poppins/v24/pxiByp8kv8JHgFVrLEj6Z1xlFQ.woff2) |

Copyright 2020 The Poppins Project Authors. The original notice and SIL Open Font License 1.1 are in [OFL.txt](../src/app/fonts/OFL.txt), sourced from the [Google Fonts repository revision](https://github.com/google/fonts/blob/7dc16b7de42db624b902f2292b68ed9e489e5053/ofl/poppins/OFL.txt). The English preview uses Latin characters. Unsupported characters use the configured fallback.

Page and section headings use 24 and 18 px at weight 600. Card headings use 14 px/500, body text 14 px/400, desktop navigation 13 px/500, and supporting text 12–13 px/400. Mobile tab labels use 13 px/500 and fit five 44 px targets at 320 px. Buttons use 14 px/500. Statistics use 28 px/600 and request tabular numerals.

## Tokens and appearance

[Semantic CSS tokens](../src/styles/tokens.css) drive both Tailwind utilities and the local shadcn components.

| Token | Light | Dark |
| --- | --- | --- |
| Background | `#FAFAFA` | `#0A0A0A` |
| Surface | `#FFFFFF` | `#171717` |
| Primary | `#171717` | `#FAFAFA` |
| Secondary | `#F5F5F5` | `#262626` |
| Border | `#E5E5E5` | `#404040` |
| Muted text | `#666666` | `#A3A3A3` |
| Control boundary | `#858585` | `#8A8A8A` |
| Focus ring | `#525252` | `#C2C2C2` |

Light muted text is darker than the reference to maintain contrast on muted surfaces. Success, error, warning, and information use per-theme foreground, fill, and border tokens. Status and priority include text labels. The default radius is 8 px, page padding is 16 px on mobile and 24 px on desktop, and cards use 12–16 px padding. Icons use Lucide at approximately 18 px for controls and 20 px for navigation.

Appearance defaults to System. The theme selector offers Light, Dark, and System. The choice is stored locally and System follows OS changes. The theme script sets the root class before hydration. Reduced-motion preferences disable nonessential transitions.

## Components and shell

The [components configuration](../components.json) uses New York, Radix, neutral CSS variables, TypeScript, React Server Components, Tailwind 4, and the existing `@/*` alias. The official [shadcn registry](https://ui.shadcn.com/r/styles/new-york-v4/button.json) supplied Button, Card, Badge, Separator, Sidebar, Sheet, Dropdown Menu, and Tooltip. The Sidebar was adapted to the project’s breakpoints and storage requirements. Components import only the five Radix primitives they use. The [shadcn license notice](../src/components/ui/SHADCN-LICENSE.md) applies to the adopted source.

We evaluated shadcn CLI `4.24.1` with lockfile-only resolution in isolation. Its graph includes `gensync@1.0.0-beta.2`, so the CLI was neither installed nor run. Initialization followed the [official manual workflow](https://ui.shadcn.com/docs/installation/manual).

- Below 768 px, the bottom bar shows Home, Tasks, Planner, Reports, and More. More opens a keyboard-accessible Sheet with Subjects, Settings, and Appearance. The bar accounts for the device safe area.
- At 768–1023 px, the sidebar defaults to 64 px. At 1024 px and up, it defaults to 224 px. An explicit collapse or expansion persists locally. Collapsed links still have names and tooltips.
- The header is 56 px tall. Main content is capped at 1440 px. The shared navigation configuration provides active-state announcements across all six preview panels.

## Preview and accessibility

`/preview` serves fictional dashboard data and placeholder destination panels only when the server starts with `ENABLE_UI_PREVIEW=true`. The default and other values return 404, including nested routes. The landing page links to no preview route. Playwright starts separate enabled and disabled production servers from the same build.

The WCAG 2.2 AA target covers semantic navigation, headings, text contrast, visible focus, keyboard operation, overlay focus restoration, reduced motion, touch targets, and narrow wrapping. The activity chart has a text equivalent. Automated Chromium checks cover the requested widths and behavior. Screen-reader testing, physical-device safe areas, zoom, and other browsers remain for manual review. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
