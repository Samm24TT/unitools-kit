# UniTools Kit

UniTools Kit is the temporary name of an English-language student productivity web app for INTI university students. The official name is undecided. The initial private beta targets 5–10 students on December 31, 2026. The app will be free initially, with possible future monetization and a maximum operating budget of RM 30 per month.

## Status

M0-01 passed engineering review. The M1-01 App Router scaffold and private beta landing page are ready for engineering review. Authentication, database access, and productivity features are planned for later milestones.

## Approved MVP

- Invite-only email and password authentication, with manual invitations through Supabase, login, logout, and password recovery.
- Dashboard with today's tasks, upcoming deadlines, overdue tasks, and weekly progress.
- Task management with deadlines and priorities, academic subject management, and a weekly calendar combining task deadlines and scheduled events.
- Historical weekly reports in the app and optional automated report emails on Monday at approximately 8 AM in the user's timezone.
- Profile settings, timezone configuration with `Asia/Kuala_Lumpur` as the default, and account deletion.
- Responsive, mobile-first interface.

AI, payments, subscriptions, collaboration, native mobile apps, and advanced academic tools are outside the MVP.

## Technology

The approved stack is Next.js App Router, React, strict TypeScript, Tailwind CSS, Supabase Auth, PostgreSQL with Row Level Security (RLS), pnpm, and GitHub. The application will be a modular monolith. Zod, Vitest, Playwright, Resend, and GitHub Actions are proposed additions. Vercel is the preferred deployment candidate, pending commercial-use eligibility and budget verification.

## Local development

Use Node.js 22.23.4 and pnpm 12.25.1, the versions used to verify this scaffold. Install from the lockfile and start the development server.

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

Open localhost on port 3000 in a browser. The scaffold needs no cloud credentials. [.env.example](.env.example) records how environment configuration will be introduced in later milestones.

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

## Project documentation

- [Agent instructions](AGENTS.md)
- [Roadmap](ROADMAP.md)
- [Product requirements](docs/PRODUCT_REQUIREMENTS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Data model](docs/DATA_MODEL.md)
- [Security](docs/SECURITY.md)
- [Decisions](docs/DECISIONS.md)
- [Technical debt](docs/TECHNICAL_DEBT.md)
