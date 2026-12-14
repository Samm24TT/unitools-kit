# UniTools Kit

UniTools Kit is the temporary name of an English-language student productivity web app for INTI university students. The official name is undecided. The initial private beta targets 5–10 students on December 31, 2026. The app will be free initially, with possible future monetization and a maximum operating budget of RM 30 per month.

## Status

M1 closed after the protected M1-03 merge and successful push and manual CI runs. M2-01B and M2-01C closed after engineering review, product-owner visual acceptance, and the protected [PR #2](https://github.com/Samm24TT/unitools-kit/pull/2) merge. Authentication, database access, and productivity features are planned for later milestones.

## Repository and licensing

The owner approved public source visibility on December 8, 2026 for [Samm24TT/unitools-kit](https://github.com/Samm24TT/unitools-kit). Application registration is invite-only, and production student data is private and access-controlled.

Copyright remains with the respective rights holders. The project has no open-source license grant. GitHub’s terms permit viewing and forking a public repository. Other reuse is subject to applicable copyright and existing third-party license obligations. [GitHub’s repository licensing guidance](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository)

## Approved MVP

- Invite-only email and password authentication, with manual invitations through Supabase, login, logout, and password recovery.
- Dashboard with today's tasks, upcoming deadlines, overdue tasks, and weekly progress.
- Task management with deadlines and priorities, academic subject management, and a weekly calendar combining task deadlines and scheduled events.
- Historical weekly reports in the app and optional automated report emails on Monday at approximately 8 AM in the user's timezone.
- Profile settings, timezone configuration with `Asia/Kuala_Lumpur` as the default, and account deletion.
- Responsive, mobile-first interface.

AI, payments, subscriptions, collaboration, native mobile apps, and advanced academic tools are outside the MVP.

## Technology

The approved stack is Next.js App Router, React, strict TypeScript, Tailwind CSS, Supabase Auth, PostgreSQL with Row Level Security (RLS), pnpm, and GitHub. The application will be a modular monolith. Prettier, Vitest, and Playwright are configured locally. GitHub Actions runs automated verification. Zod and Resend are proposed additions. Vercel is the preferred deployment candidate, pending commercial-use eligibility and budget verification.

## Local development

Use Node.js 22.23.4 and pnpm 12.25.1, the versions used to verify this scaffold. Install from the lockfile and start the development server.

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

Open localhost on port 3000 in a browser. To review the fictional UI, put ENABLE_UI_PREVIEW=true in your ignored .env.local, restart the server, and visit /preview. The default is disabled. See the [design system](docs/UI_DESIGN_SYSTEM.md) and [.env.example](.env.example).

| Script | What it does |
| --- | --- |
| `pnpm dev` | Start the development server. |
| `pnpm build` | Create the production build. |
| `pnpm start` | Serve the production build after running `pnpm build`. |
| `pnpm lint` | Run the ESLint CLI. |
| `pnpm typecheck` | Generate Next.js route types and run TypeScript without emitting JavaScript. |

The pinned [package manifest](package.json) and lockfile record the installed versions.

| Package | Version |
| --- | --- |
| Next.js and its ESLint plugin | 16.5.0 |
| React and React DOM | 19.3.1 |
| TypeScript | 5.9.3 |
| Tailwind CSS and its Turbopack adapter | 4.3.5 |
| ESLint, ESLint JS rules, and typescript-eslint | 10.16.0, 10.0.1, and 8.74.0 |
| Node, React, and React DOM type definitions | 22.20.7, 19.3.3, and 19.3.0 |
| pnpm | 12.25.1 |
| Prettier | 3.10.2 |
| Vitest and Vite | 5.1.2 and 8.4.1 |
| Playwright Test | 1.65.2 |
| React and Hooks lint plugin | 5.30.8 |

## Local Supabase development

The landing page and fictional preview work without Supabase. For backend development, start Docker Desktop in Linux-container mode (WSL2 on Windows) and confirm `docker version` reports a Linux server. Install the repository's pinned dependencies with `pnpm install --frozen-lockfile`. The committed Supabase configuration is ready to use with the project-local CLI.

Create a loopback-only Docker network once. If the network already exists, confirm its `com.docker.network.bridge.host_binding_ipv4` option is `127.0.0.1` before reusing it.

```powershell
docker network create --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 unitools-kit-supabase-local
pnpm exec supabase start --network-id unitools-kit-supabase-local
```

Check the Supabase containers' published ports and the host listeners after starting. Each published service must bind to loopback. Stop the stack if a service binds to a non-loopback address.

Use `pnpm exec supabase status` privately to identify the local API URL and its **publishable** key. Put only those two values into ignored `.env.local` using the names in [.env.example](.env.example). Restart Next.js after changing them. Keep all other values from CLI output out of application files and logs. Local Auth allows administrative invitations and blocks public sign-up and anonymous sign-ins. Use fictional accounts and the local mail catcher for invitation testing.

When finished, use `pnpm exec supabase stop` to stop services and retain local data. See [Architecture](docs/ARCHITECTURE.md) for the SSR clients and migration workflow, and [Security](docs/SECURITY.md) for the trust boundaries.

## Formatting and testing

The required `pnpm verify` workflow runs with Supabase variables unset. It uses no Docker engine, Supabase credentials, or running database. Local Supabase smoke checks are separate.

Run `pnpm format` to apply Prettier to code and configuration. Markdown planning files retain their existing formatting. Run `pnpm format:check` to check formatting without writing files.

Install the pinned Chromium browser once per Playwright upgrade, then run the full verification workflow.

```powershell
pnpm exec playwright install chromium
pnpm verify
```

Vitest discovers Node.js tests in `tests/unit`. Playwright discovers browser specs in `tests/e2e` and launches isolated preview-disabled and preview-enabled production servers on `loopback ports 41731 and 41732`. The browser scripts build the application before starting the server. `pnpm verify` uses that build for its browser step. Playwright writes ignored artifacts to `test-results/playwright` and its HTML report to `playwright-report`.

| Script | What it does |
| --- | --- |
| `pnpm format` | Apply Prettier formatting. |
| `pnpm format:check` | Check Prettier formatting. |
| `pnpm test` | Run Vitest once. |
| `pnpm test:watch` | Run Vitest in watch mode. |
| `pnpm test:e2e` | Build and test the production app in Chromium. |
| `pnpm test:e2e:ui` | Build and open Playwright UI mode. |
| `pnpm verify` | Check formatting, lint, types, unit tests, production build, and browser tests. |

## Continuous integration

The [Verify workflow](.github/workflows/verify.yml) runs on pull requests to `main`, pushes to `main`, and manual dispatch from GitHub Actions. It uses a standard Linux runner, checks the frozen pnpm lockfile, installs Chromium with its system dependencies, and runs `pnpm verify`. Browser failure reports use fictional data and are retained for five days.

The branch protection policy requires a pull request and the successful Verify application job on an up-to-date branch. Resolve all review conversations before squash merging. Engineering approval governs merges even though the solo-development policy requires zero approving GitHub reviews.

## Project documentation

Codex discovers the [project-local skills](.agents/skills/) when opened in this repository. Use `/skills` to browse them or mention `$unitools-ui-design`, `$unitools-engineering`, or `$unitools-testing` in a prompt. See the [agent instructions](AGENTS.md) for project scope and approvals.

- [Agent instructions](AGENTS.md)
- [Roadmap](ROADMAP.md)
- [Product requirements](docs/PRODUCT_REQUIREMENTS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Data model](docs/DATA_MODEL.md)
- [Security](docs/SECURITY.md)
- [Decisions](docs/DECISIONS.md)
- [Technical debt](docs/TECHNICAL_DEBT.md)
