# UniTools Kit

UniTools Kit is the temporary name of an English-language student productivity web app for INTI university students. The official name is undecided. The initial private beta targets 5–10 students on December 31, 2026. The app will be free initially, with possible future monetization and a maximum operating budget of RM 30 per month.

## Status

This private project is at M0 planning. The local repository contains the documentation baseline. M1 application scaffolding starts after engineering review.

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

## Project documentation

- [Agent instructions](AGENTS.md)
- [Roadmap](ROADMAP.md)
- [Product requirements](docs/PRODUCT_REQUIREMENTS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Data model](docs/DATA_MODEL.md)
- [Security](docs/SECURITY.md)
- [Decisions](docs/DECISIONS.md)
- [Technical debt](docs/TECHNICAL_DEBT.md)
