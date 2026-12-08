# Decisions

## Approved product decisions

- UniTools Kit is the temporary project name. The approved GitHub repository is public and named `Samm24TT/unitools-kit`. The official product name is undecided.
- The English-language private beta targets 5–10 INTI university students on December 31, 2026. The app is free initially, with possible future monetization and a maximum operating budget of RM 30 per month.
- Registration is invite-only with invitations managed manually through Supabase. Authentication uses email and password.
- The approved MVP includes the dashboard, tasks, subjects, weekly calendar, historical in-app reports, automated email reports, and account and timezone settings, including account deletion. The interface is mobile-first.
- Weekly email is user-controlled and targets Monday at approximately 8 AM in the user's timezone. New profiles default to `Asia/Kuala_Lumpur`. Report intervals run from Monday 00:00 inclusive to the following Monday 00:00 exclusive in the user's timezone.
- AI, payments, subscriptions, collaboration, native mobile apps, and advanced academic tools are outside the MVP.

## Repository visibility history

- M0-01 approved private repository visibility.
- On December 8, 2026, the product owner approved public visibility for `Samm24TT/unitools-kit`, superseding the M0-01 decision. Invite-only registration, access-controlled production student data, and the free initial business model with possible future monetization and a RM 30 monthly cap are still approved.
- Copyright remains with the respective rights holders. GitHub’s terms allow public repositories to be viewed and forked. Other reuse is subject to applicable copyright and existing third-party licenses. The owner has granted no open-source license for the project. [GitHub’s repository licensing guidance](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository)

## Approved technical direction

Use a modular monolith with Next.js App Router, React, strict TypeScript, Tailwind CSS, Supabase Auth, PostgreSQL with RLS, pnpm exclusively, and GitHub. Keep dependencies and infrastructure to what the MVP needs.

## M1-02 tooling

- Prettier formats code and configuration. Generated files, browser reports, lockfiles, and existing Markdown planning files are excluded.
- Vitest uses the Node.js environment and the same `@/*` source alias as the application. Playwright uses separate Chromium projects for 320 px, 360 px, and 1280 px and manages a loopback-only production server.
- ESLint uses the JavaScript and TypeScript recommended rules, the standalone Next.js Core Web Vitals rules, and explicit React list, component, and Hooks rules from `eslint-plugin-react-x`. The configured rules cover Hooks ordering and effect dependencies. React Compiler-specific diagnostics are outside this lint configuration.
- `pnpm verify` runs the formatter check, lint, type checking, unit tests, and the browser script, which builds the app once.

## Proposed engineering decisions

| Proposal | Intended use |
| --- | --- |
| Zod | Server-side input validation. |
| Resend | Weekly report email delivery. |
| GitHub Actions | Repeatable CI checks in the public repository. |

M2 engineering review will choose how to persist reliable task lifecycle information. The [product requirements](PRODUCT_REQUIREMENTS.md) list feature details to settle before implementation.

## Unresolved infrastructure questions

- Vercel is the preferred hosting candidate. Verify commercial-use eligibility and confirm that hosting, database, scheduling, and email together fit the RM 30 monthly cap before selecting plans or provisioning services.
- Select an authenticated scheduler with enough frequency for delivery near 8 AM across user timezones. Verify retry handling and operational limits.
- Confirm Supabase plan suitability and email arrangements for invitations and password recovery. Verify report provider requirements for sender verification, quotas, and delivery reconciliation.
