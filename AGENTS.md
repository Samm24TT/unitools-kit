# UniTools Kit agent instructions

## Project-local Codex skills

From this repository, use `/skills` in Codex or mention `$unitools-ui-design` for interface work, `$unitools-engineering` for scoped implementation, or `$unitools-testing` for verification. Codex discovers these skills in [`.agents/skills/`](.agents/skills/). This file and the linked project specifications govern scope and approvals.

## Scope and dependencies

- Follow the [product requirements](docs/PRODUCT_REQUIREMENTS.md), [roadmap](ROADMAP.md), and [decision record](docs/DECISIONS.md). Keep work within the approved MVP and the authorized milestone. M0 passed engineering review. Follow the review status recorded in the roadmap.
- Use pnpm exclusively for package management and project scripts. Follow the [UI design system](docs/UI_DESIGN_SYSTEM.md) for typography, tokens, and accessibility. Keep development previews server-gated and use fictional data.
- Reuse existing code and platform capabilities. Add a dependency only when it solves a concrete problem that the existing stack does not address.
- Obtain product-owner approval for the icon library, colors, typography, application layout, and visual identity before implementing the design system.
- Preserve strict TypeScript. Use explicit types at trust boundaries and avoid suppressing type errors.
- Consult the bundled Next.js guides in `node_modules/next/dist/docs/` before changing App Router conventions or using a framework API. Follow deprecation guidance for the installed release.

## Security and operations

- Never expose secrets or privileged credentials in source control, browser bundles, logs, or responses. Use placeholders in tracked environment examples.
- Enforce authorization on the server and preserve database security, including RLS. Never bypass ownership checks to make a feature work.
- Keep personal data, credentials, absolute local paths, real student records, and generated artifacts out of the public repository and CI artifacts. Use fictional test data.
- Use read-only, secret-free pull-request verification and pin external GitHub Actions to verified full commit SHAs.
- Obtain owner approval before destructive database changes. Never merge, deploy, or incur costs without authorization.

## Verification and handoff

- Add appropriate tests for new functionality, including access-control and data-ownership coverage when relevant.
- Put deterministic, service-independent Vitest tests under `tests/unit` and browser specs under `tests/e2e`. Use accessible locators and condition-based browser assertions.
- Run `pnpm verify` for changes to the application or its tooling. Playwright owns its production server and uses an isolated loopback port.
- Report assumptions, blockers, the checks actually run, and their results. Claim a test passed only after it executed successfully.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
