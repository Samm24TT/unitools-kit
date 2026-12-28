# AnyWeek design system

The M2-01B shell and M2-01C refinements passed engineering review and received explicit product-owner visual acceptance. M5-01 adds the AnyWeek brand, light-mode indigo accents and the Dashboard and Tasks redesign, which the product owner visually accepted on December 19, 2026. The application uses compact surfaces, semantic status colors, and self-hosted Poppins.

## Brand

Write AnyWeek in text. The lowercase `anyweek` wordmark appears only in the logo, set in Poppins 600 beside the AW monogram. [`Brand`](../src/components/brand/brand.tsx) renders both and announces the product name once. The monogram uses the `--brand` token. The favicon is a separate tile that stays legible at 16 px; do not use the full monogram there.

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
| Background | `#FAFAFA` | `#0B0D12` |
| Surface | `#FFFFFF` | `#12151C` |
| Border | `#E5E5E5` | `#232733` |
| Text | `#171717` | `#F1F5F9` |
| Muted text | `#666666` | `#94A3B8` |
| Primary | `#171717` | `#4F46E5` |
| Primary foreground | `#FAFAFA` | `#FFFFFF` |
| Brand | `#4F46E5` | `#A5B4FC` |
| Primary soft | `#4F46E5` | `#A5B4FC` |
| Primary muted | `#666666` | `#3B3F8C` |
| Secondary | `#F5F5F5` | `#1C202B` |
| Control boundary | `#858585` | `#7C89A2` |
| Focus ring | `#4F46E5` | `#A5B4FC` |
| Success | `#166534` | `#4ADE80` |
| Warning | `#854D0E` | `#FBBF24` |
| Error | `#B91C1C` | `#F87171` |
| Info | `#1E40AF` | `#60A5FA` |

Light surfaces and actions retain the monochrome palette, including black primary buttons. In light mode indigo is an accent only, for the brand, focus, the current page, today and progress. On the light card it has 6.29:1 contrast. Status and priority use labeled per-theme semantic colors.

Borders use the border token by default, set in the base layer because Tailwind otherwise draws them in the text color. Outline buttons, links styled as buttons and form fields use the stronger control boundary, so controls stay distinct from cards. The dark primary fill has 2.90:1 contrast against the card, so the primary control boundary uses `#818CF8`, which has 6.12:1 contrast. The same color outlines ordinary chart bars while their fills use primary muted. Primary soft fills today's bar and progress indicators and supplies the dark focus color. White text on primary is 6.29:1, white on the `#554CE5` primary hover fill is 5.91:1, and muted text on the dark card is 7.12:1.

Active navigation uses a persistent edge and background. Desktop and bottom-bar labels also use an underline. Hover uses a separate surface treatment. The default radius is 8 px, page padding is 16 px on mobile and 24 px on desktop, and cards use 12–16 px padding. Icons use Lucide at approximately 18 px for controls and 20 px for navigation.

Appearance defaults to System. The theme selector offers Light, Dark, and System. The choice is stored locally and System follows OS changes. The theme script sets the root class before hydration. Reduced-motion preferences disable nonessential transitions.

## Components and shell

The [components configuration](../components.json) uses New York, Radix, neutral CSS variables, TypeScript, React Server Components, Tailwind 4, and the existing `@/*` alias. The official [shadcn registry](https://ui.shadcn.com/r/styles/new-york-v4/button.json) supplied Button, Card, Badge, Separator, Sidebar, Sheet, Dropdown Menu, and Tooltip. The Sidebar was adapted to the project’s breakpoints and storage requirements. Components import only the five Radix primitives they use. The [shadcn license notice](../src/components/ui/SHADCN-LICENSE.md) applies to the adopted source.

We evaluated shadcn CLI `4.24.1` with lockfile-only resolution in isolation. Its graph includes `gensync@1.0.0-beta.2`, so the CLI was neither installed nor run. Initialization followed the [official manual workflow](https://ui.shadcn.com/docs/installation/manual).

- Below 768 px, the header shows only the brand, and the bottom bar shows Home, Tasks, Planner, Reports, and More. More opens a keyboard-accessible Sheet with Subjects, Settings, Appearance and Sign out. Wider screens have the same choices in the account menu. The bar accounts for the device safe area.
- At 768–1023 px, the sidebar defaults to 64 px. At 1024 px and up, it defaults to 224 px. An explicit collapse or expansion persists locally. Collapsed links still have names and tooltips.
- The header is 56 px tall. Main content is capped at 1440 px. The shared navigation configuration provides active-state announcements across all six preview panels.

## Tasks, dates and states

[Task rows](../src/features/tasks/task-row.tsx) are shared by Tasks and the dashboard. Each has a 44 px checkbox, a title that opens the editor from anywhere else on the row, the subject, deadline and priority, and an actions menu. [`TaskManager`](../src/features/tasks/task-manager.tsx) owns the add and edit sheet, the removal confirmation and the status message. Focus returns to the control that opened a panel, or to Add task when that row is gone.

[Today's schedule](../src/app/dashboard/today-schedule.tsx) sits above the dashboard's task lists. Only the next class is tinted, and every group has a text label. From 768 px it lists the whole day. Below that it shows one event under way and the next one, clamps long text, and opens the rest with a button that reports its state. Keep the first task at or above 360 px on a 390 px phone.

[Date helpers](../src/lib/dates.ts) format every date and time as "Tomorrow, 11:59 PM" or "Wed 23 Dec, 9:00 AM" in the workspace timezone. Each page names the timezone once.

Form fields use 16 px text below 768 px, because iOS zooms the page for smaller text. Messages render only when there is something to say; never leave an empty alert. Loading states use [skeleton blocks](../src/components/layout/skeleton.tsx) inside the page's Suspense boundary.

## Public pages, planner and settings

The landing page is one column of sections without gradients or illustrations. Buttons stay black in light mode and indigo marks only the label, icons and today.

The event form asks for one date and two times, side by side from 640 px and stacked below that so that AM and PM are never cut off.

"Repeat weekly" opens a last date and says how many events it makes. The [form](../src/features/planner/event-form.tsx) keeps its values whatever the server answers. Warnings about overlaps and conflicts use a `Notice` with the warning tone, which takes focus so that a second press of Enter confirms nothing. Buttons that change several events name the number, such as "Save 9 events". A repeating entry adds one line, "Weekly" or "Weekly, moved", with an icon.

Planner entries share one style on the landing page and in the application. Class uses the `--class-bg` tint with the brand edge, study the info colors, and deadlines a dashed control boundary. Color always repeats a text label. The [day strip](../src/features/planner/day-strip.tsx) picks one day below 768 px.

[`ActivityChart`](../src/components/charts/activity-chart.tsx) hides its drawing from assistive technology, so give the same figures as text. Use [`ConfirmDialog`](../src/components/ui/confirm-dialog.tsx) before removing anything; focus starts on Cancel, also below other choices. Use [`useStatusToast`](../src/components/ui/status-toast.tsx) for the result. Settings shows Light, Dark and System as a radio group; menus keep the compact selector.

## Preview and accessibility

`/preview` serves fictional dashboard data and placeholder destination panels only when the server starts with `ENABLE_UI_PREVIEW=true`. The default and other values return 404, including nested routes. The landing page links to no preview route. Playwright starts separate enabled and disabled production servers from the same build.

The Demo account indicator stays in the header. One dashboard notice explains the fixed sample statistics. Add task opens a preview dialog with a description, keyboard dismissal, and focus return. Task completion uses native checkboxes with 24 px circles and 44 px touch targets. These interactions are temporary and the sample statistics stay fixed.

Weekly progress is 12 of 15 tasks, or 80%. The three subject goals sum to the weekly goal and the subject totals match the Mon–Sun activity chart. Friday represents today in the fictional snapshot. The selected day has an underlined label and screen-reader text as well as a primary-soft bar.

The WCAG 2.2 AA target covers semantic navigation, headings, text contrast, visible focus, keyboard operation, overlay focus restoration, reduced motion, touch targets, and narrow wrapping. The activity chart has a text equivalent, and each progress bar has an accessible name and value. Automated Chromium checks cover 320, 360, 375, 390, 768, 1024, and 1280 px in both themes. Screen-reader testing, physical-device safe areas, zoom, and other browsers remain for manual review. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
