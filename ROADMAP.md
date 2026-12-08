# Roadmap

The target for the invite-only private beta is December 31, 2026. M0-01 established the documentation baseline and passed engineering review. M1-01 passed engineering review and was closed by a local fast-forward to main. M1-02 implements formatting, lint, unit tests, and production browser tests and awaits engineering review.

| Milestone | Scope and exit criteria |
| --- | --- |
| M0 — Planning and repository documentation | Establish the local Git baseline, document the approved MVP and architecture, and review open decisions before scaffolding. |
| M1 — Project foundation | Scaffold Next.js with React, strict TypeScript, Tailwind CSS, and pnpm. Establish module boundaries and repeatable local checks. Review proposed tooling and CI. |
| M2 — Authentication and database | Implement the manual invitation flow, login, logout, password recovery, schema and RLS, profile and timezone settings, and account deletion. Review the task lifecycle persistence strategy and ownership tests. |
| M3 — Core productivity tools | Deliver dashboard, tasks, subjects, and the weekly planner, including events and task deadlines. Capture task lifecycle information using the M2 design. |
| M4 — Weekly reports | Deliver historical in-app reports, user-controlled email preferences, and scheduled email delivery near Monday 8 AM local time. Verify week boundaries, historical accuracy, and retry behavior. |
| M5 — User experience | Validate responsive, mobile-first core workflows, keyboard access, and loading, empty, and error states. |
| M6 — Production readiness | Verify hosting eligibility and the RM 30 monthly cap. Validate security, rate limits, reporting, email delivery, and account deletion before requesting deployment authorization. |
| M7 — Private beta | With authorization, deploy and invite 5–10 INTI students through Supabase. Confirm core workflows and collect feedback. |
