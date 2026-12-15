# Roadmap

The target for the invite-only private beta is December 31, 2026. M0-01 established the documentation baseline and passed engineering review. M1-01 passed engineering review and was closed by a local fast-forward to main. M1-02 passed engineering review and was integrated into main. M1 formally closed after the protected M1-03 merge and successful push and manual-dispatch verification.

M2-01B and M2-01C closed after engineering review, explicit product-owner visual acceptance, and the protected [PR #2](https://github.com/Samm24TT/unitools-kit/pull/2) squash merge with successful post-merge verification. M2-01D closed after the protected [PR #3](https://github.com/Samm24TT/unitools-kit/pull/3) merge, post-merge verification, and skill discovery on main. M2-02A planning is approved. M2-02B closed with passing CI after the protected [PR #4](https://github.com/Samm24TT/unitools-kit/pull/4) squash merge. M2-03A, M2-04B and M2-04C have closed, as recorded below. Outstanding accessibility checks and the December 15 Next.js security review remain in [technical debt](docs/TECHNICAL_DEBT.md).

| Milestone | Scope and exit criteria |
| --- | --- |
| M0 — Planning and repository documentation | Establish the local Git baseline, document the approved MVP and architecture, and review open decisions before scaffolding. |
| M1 — Project foundation | Scaffold Next.js with React, strict TypeScript, Tailwind CSS, and pnpm. Establish repeatable local checks and GitHub CI. Protect main with pull requests and verification. |
| M2 — Design system, authentication, and database | Start with M2-01 design system and application layout after product-owner approval. In subsequent M2 tasks, implement the manual invitation flow, login, logout, password recovery, schema and RLS, profile and timezone settings, and account deletion. Review the task lifecycle persistence strategy and ownership tests. |
| M3 — Core productivity tools | Deliver dashboard, tasks, subjects, and the weekly planner, including events and task deadlines. Capture task lifecycle information using the M2 design. |
| M4 — Weekly reports | Deliver historical in-app reports, user-controlled email preferences, and scheduled email delivery near Monday 8 AM local time. Verify week boundaries, historical accuracy, and retry behavior. |
| M5 — User experience | Refine the UI for production usability. Validate responsive, mobile-first core workflows, keyboard access, and loading, empty, and error states. |
| M6 — Production readiness | Verify hosting eligibility and the RM 30 monthly cap. Validate security, rate limits, reporting, email delivery, and account deletion before requesting deployment authorization. |
| M7 — Private beta | With authorization, deploy and invite 5–10 INTI students through Supabase. Confirm core workflows and collect feedback. |

M2-03A closed after the protected [PR #5](https://github.com/Samm24TT/unitools-kit/pull/5) squash merge and successful post-merge CI. M2-04B and M2-04C closed after the protected [PR #6](https://github.com/Samm24TT/unitools-kit/pull/6) squash merge at `74df305adaf497295ed3919da7abaf8cf90c4775` and successful post-merge CI. M3-01 adds persistent task management and live dashboard statistics and awaits engineering review and hosted smoke verification. Subjects management, the weekly planner and reports remain in later M3 and M4 tasks. The December Next.js advisory review and any required remediation are mandatory before production deployment or real-student onboarding.
