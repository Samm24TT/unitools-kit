# UniTools Kit agent instructions

## Scope and dependencies

- Follow the [product requirements](docs/PRODUCT_REQUIREMENTS.md), [roadmap](ROADMAP.md), and [decision record](docs/DECISIONS.md). Keep work within the approved MVP and the authorized milestone. M1 requires engineering review of M0.
- Use pnpm exclusively for package management and project scripts.
- Reuse existing code and platform capabilities. Add a dependency only when it solves a concrete problem that the existing stack does not address.
- Preserve strict TypeScript when implementation begins. Use explicit types at trust boundaries and avoid suppressing type errors.

## Security and operations

- Never expose secrets or privileged credentials in source control, browser bundles, logs, or responses. Use placeholders in tracked environment examples.
- Enforce authorization on the server and preserve database security, including RLS. Never bypass ownership checks to make a feature work.
- Obtain owner approval before destructive database changes. Never merge, deploy, or incur costs without authorization.

## Verification and handoff

- Add appropriate tests for new functionality, including access-control and data-ownership coverage when relevant.
- Report assumptions, blockers, the checks actually run, and their results. Claim a test passed only after it executed successfully.
