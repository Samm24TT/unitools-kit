---
name: unitools-testing
description: Design regression tests, verify changes, or review test and CI evidence for UniTools Kit.
---

# UniTools Kit testing

Follow [AGENTS.md](../../../AGENTS.md) and the [README verification workflow](../../../README.md#formatting-and-testing).

- Cover changed behavior with meaningful assertions and preserve existing regression coverage. Include access-control and cross-account ownership checks when affected. Keep Vitest unit tests under `tests/unit` and Playwright browser specs under `tests/e2e`.
- Use deterministic fictional fixtures, accessible locators, and condition-based browser assertions. Keep unit tests service-independent and let Playwright own the isolated loopback servers. Preserve enabled and default-disabled preview coverage when the gate changes. Keep assertions tied to the intended behavior even when a test fails.
- For responsive changes, check relevant widths from 320, 360, 375, 390, 768, 1024, and 1280 px. Verify applicable theme, keyboard, focus, accessible names, contrast, and touch behaviors using the [UI design system](../../../docs/UI_DESIGN_SYSTEM.md). Distinguish automated accessibility checks from manual screen-reader, physical-device safe-area, zoom, and non-Chromium evaluation.
- Run `pnpm verify` for unified local verification and check the required Verify application CI result for the actual pull-request head. Report the checks run, test counts, failures, skips, and coverage limitations.
