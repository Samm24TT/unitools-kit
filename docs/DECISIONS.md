# Decisions

## Approved product decisions

- The product name is AnyWeek, approved by the product owner on December 19, 2026. UniTools Kit was the temporary name. The GitHub repository stays public and named `Samm24TT/unitools-kit`.
- The English-language private beta targets 5–10 INTI university students aged 18 or over. It starts once M6 closes; the earlier date, December 31, 2026, no longer applies. The app is free initially, with possible future monetization and a maximum operating budget of RM 30 per month.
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

## M1-03 GitHub workflow and repository policy

- The Verify workflow runs on pull requests to `main`, pushes to `main`, and manual dispatch. It uses a standard Linux runner, pinned action commits, a frozen pnpm install, and the local `pnpm verify` command. It uploads only browser failure diagnostics with fictional data and five-day retention.
- Use read-only workflow tokens, keep GitHub’s approval controls for external-contributor workflows, and avoid secrets in pull-request jobs. Use the available free Dependabot alerts, secret scanning, and push protection. Dependency updates are reviewed under the release-age, compatibility, and supply-chain policies.
- Permit squash merges only, delete merged feature branches automatically, and keep auto-merge disabled. Protect `main` with pull requests, zero mandatory approving reviews for solo development, the successful verification job, up-to-date branches, resolved conversations, and linear history. Apply the rule to administrators, prohibit force pushes and branch deletion, and grant no unrestricted bypass. Engineering approval remains required for merges.
- M2-01 is the design system and application layout. The product owner must approve the icon library, colors, typography, application layout, and visual identity before implementation. Subsequent M2 tasks cover authentication and the database foundation. M5 covers UI refinement and production usability.

## M2-01B UI

The product owner approved Poppins in place of Geist, a monochrome shadcn design system, Lucide icons, responsive workspace navigation, and Light, Dark, and System appearance. The [UI design system](UI_DESIGN_SYSTEM.md) specifies the tokens, components, and preview gate.

## M2-01C visual refinements

The product owner approved the navy and indigo dark palette, the monochrome light theme, and the dashboard refinements. The approved palette is centralized in semantic tokens. Supporting boundaries preserve control and chart contrast, and active navigation uses a persistent edge distinct from hover. The [UI design system](UI_DESIGN_SYSTEM.md) records the token values and contrast pairings.

The dashboard preview uses one fictional snapshot for chart, subject, and weekly totals. The Add task dialog explains the preview behavior. The completion checkboxes are temporary and leave sample statistics fixed.

Engineering review passed and the product owner explicitly accepted the M2-01B shell and M2-01C refinements. Both closed after the protected [PR #2](https://github.com/Samm24TT/unitools-kit/pull/2) squash merge at `94ee9d0597266b67e5d85b8d1757b35956f624ae` and successful post-merge verification.

## M2-01D project-local Codex skills

The product owner approved three instruction-only repository skills. `unitools-ui-design` supports design implementation and review, `unitools-engineering` supports scoped feature and maintenance work, and `unitools-testing` supports regression testing and verification. The skills use the existing project documents as authorities and follow the approval boundaries in [AGENTS.md](../AGENTS.md).

M2-01D closed after engineering approval, the protected [PR #3](https://github.com/Samm24TT/unitools-kit/pull/3) squash merge, successful post-merge CI, and Codex skill discovery on main at `d5e0389c9c619088132c32de57be554b56743919`.

## M2-02B hosted Supabase development foundation

Use exact Supabase JS, SSR, and project-local CLI pins under the existing pnpm policies. The product owner approved a dedicated Supabase Free development project, unitools-kit-dev in Singapore subject to availability. Docker is optional because Windows Docker Desktop published wildcard ports despite the loopback bridge configuration. Keep the hosted development project separate from production, use publishable-key clients and request-scoped SSR cookies, and activate proxy refresh with the first session-bearing routes in M2-03A. Validate the two optional public settings with a small typed parser. Zod remains proposed for later input validation. The foundation establishes the migration workflow and leaves application schemas and RLS policies for the tasks that own them.

M2-02B closed after the protected [PR #4](https://github.com/Samm24TT/unitools-kit/pull/4) squash merge and successful post-merge verification. The owner confirmed deletion of the hosted fictional account.

## M2-04C hosted database verification

The owner approved using the existing Supabase Free development project, `unitools-kit-dev`, in Tokyo (`ap-northeast-1`) after the CLI confirmed its region. The owner also approved recreation of expendable fictional development data for recovery. The PostgreSQL 17.12 development project applied only `20261215100000_database_foundation.sql`. Production migrations and deployment require separate authorization.

Hosted verification confirmed existing-user profile backfill, new-user trigger provisioning, two-user isolation and sequential deletion cascades. The public-schema types were generated from the verified development target after the migration. See the [hosted verification record](../supabase/README.md#m2-04c-execution-and-verification). The December Next.js security review and any required remediation remain mandatory before deployment or real-student onboarding.

## M2-04B and M2-04C closure

M2-04B, the four-table database foundation with RLS, same-owner constraints and append-only task history, and M2-04C, its hosted development apply and verification, passed engineering review. Both closed after the protected [PR #6](https://github.com/Samm24TT/unitools-kit/pull/6) squash merge at `74df305adaf497295ed3919da7abaf8cf90c4775` and successful post-merge CI. No further migration is applied by M3-01.

## M3-01 task management

- `/tasks` is a private, non-cacheable route. The page verifies identity with Auth claims before any output streams, so anonymous requests receive an HTTP redirect to `/login`. Each server action verifies claims again before touching data.
- Creates and edits write only the granted columns: title, description, priority, subject and deadline. Edits match the verified owner, live row and expected revision. Status changes use `transition_task` with the expected revision, and removal uses `remove_task`. A stale revision or missing task produces a refresh message. A foreign or missing subject produces a generic subject message.
- Priorities are low, medium (default) and high. Statuses are pending, in progress and completed. Completing and reopening go through pending, matching the database transition rules.
- Deadlines are entered as local wall-clock minutes in the profile timezone and stored as UTC instants. Nonexistent or ambiguous local times around daylight-saving changes are rejected.
- The upcoming-deadline window is today and the following six local calendar days in the profile timezone, excluding deadlines already passed. Overdue counts exclude completed tasks.
- Search matches task titles. Filters cover status, priority and, when subjects exist, subject. Sorting supports deadline, priority and newest first. Subject management remains a later M3 task.

M3-01 closed after engineering approval, the owner-assisted [hosted task verification](../README.md#m3-01-execution-and-verification), the protected [PR #7](https://github.com/Samm24TT/unitools-kit/pull/7) squash merge at `a0470dd5019126138abb11dbcfcb24dd4db45535`, and successful post-merge CI.

## M3-02 subject management

- `/subjects` is a private, non-cacheable route that verifies identity before streaming, like `/tasks`. Each server action verifies Auth claims again and uses the request-scoped publishable-key client.
- Creating and renaming write only the granted `name` column. Renames match the verified owner. Names follow the database rule: trimmed, 1 to 120 characters. Duplicate names are allowed because the schema does not forbid them.
- Removal uses the reviewed `remove_subject` function. It detaches the subject's tasks, records the detachment in task history, and deletes the subject. The confirmation states how many tasks will remain without a subject.
- Subject statistics count live tasks only. Open means pending or in progress. Progress is completed divided by total, rounded to a whole percentage, and a subject without tasks shows "No tasks yet".
- The dashboard shows subject progress with links to filtered tasks. `/tasks?subject=<id>` preselects the subject filter only for an owned subject or `none`; other values are ignored.
- Desktop navigation lists Subjects. On mobile, Subjects stays in the More sheet as in the approved layout, and the bottom bar sizes its columns to its items.

M3-02 closed after engineering approval, the owner-assisted [hosted subject verification](../README.md#m3-02-execution-and-verification), the protected [PR #8](https://github.com/Samm24TT/unitools-kit/pull/8) squash merge at `c31b3fa40b6a1a1b4cdd382099900ecacaf01290`, and successful post-merge CI.

## M3-03A weekly planner architecture

- One `planner_events` table owned through `profiles`, with event kinds class, study and other, a trimmed title of 1 to 200 characters, an optional description of up to 4000 characters, an optional same-owner subject, and finite UTC start and end instants.
- The end is strictly after the start, and an event lasts at most exactly 168 elapsed hours. Overlapping events are allowed. Weekly reads use `starts_at >= week_start - 168 hours and starts_at < week_end and ends_at > week_start`, which the duration limit makes complete.
- Removal is a hard delete with no event history. Reports remain task-based.
- Every meaningful change to an editable field advances the revision. Application edits and deletes match the verified owner, the id and the expected revision.
- Removing a subject keeps its events and clears their subject through `on delete set null (subject_id)` on the composite foreign key. `remove_subject` is unchanged. Account deletion cascades events.
- The planner page reads deadlines from live tasks rather than copying them. Week boundaries use the profile timezone and are resolved to UTC independently, so local weeks can be 167, 168 or 169 hours long.
- Delivery stages are M3-03B database foundation, M3-03C hosted apply, M3-03D planner interface and M3-03E hosted verification.

## M3-03B planner database foundation

The migration `supabase/migrations/20261216100000_planner_events.sql` is additive and leaves existing objects unchanged. See the [Supabase notes](../supabase/README.md#m3-03b-planner-database-foundation) for its tests and deviations from the M3-03A proposal.

## M3-03C hosted planner migration

The owner authorized applying only `20261216100000_planner_events.sql` to the development project after a clean preflight. Hosted catalog and two-account verification passed, and the public-schema types were regenerated from the verified schema. See the [hosted record](../supabase/README.md#m3-03c-hosted-planner-migration). Production migrations still require separate authorization.

Engineering accepted M3-03B at `17c29ac3acf2fdcf73230f57f5befdc045b9bac2` and M3-03C at `2b917d9a074bc6e70121a0c1f21513a5f36c698f`.

## M3-03D weekly planner interface

- `/planner` is private and non-cacheable, verifies identity before streaming, and is covered by the session-refreshing proxy. Planner appears in the desktop sidebar and the mobile bottom bar, which now shows Home, Tasks, Planner and More.
- `?week=YYYY-MM-DD` accepts real dates whose Monday falls from 2000-01-03 through 2100-12-27 and normalizes them to that Monday. Missing values show the current local week; invalid values show the current week with a notice. Previous and next links stop at the supported range.
- Local days are resolved to UTC independently with half-open bounds, so weeks can be 167, 168 or 169 hours and a skipped or repeated local midnight is handled. Events appear on every day they overlap, with continuation labels, and deadlines appear on the day that contains them.
- Below 1280 px the week is a vertical agenda; at 1280 px and wider it is seven columns. Adding and editing use side sheets so forms never squeeze into a day column. The edit sheet stays open when a save moves an event to another day and returns focus to that event's Edit button.
- Deadlines are read from live tasks and link to task management. Completed deadlines are struck through and labelled.
- Event times are entered in the profile timezone. Skipped and repeated local times are rejected with a specific message. Stored instants are UTC, so changing the profile timezone keeps each event's instant and changes only its displayed local time.
- The server action writes only kind, title, description, subject, start and end, and scopes edits and removals to the verified owner, id and expected revision. A stale or foreign target produces a refresh message and changes nothing.

## M3-03E planner visual acceptance

On December 16, 2026, the product owner reviewed the planner at mobile and desktop sizes in Light, Dark and System themes, with weekly navigation and the add and edit sheets, and explicitly accepted its visual design. The [hosted planner verification](../README.md#m3-03e-execution-and-verification) passed the same day.

M3-03 closed after engineering approval, the protected [PR #9](https://github.com/Samm24TT/unitools-kit/pull/9) squash merge at `12e6ea1a10368ed6148851725547048a6cc7a13a`, and successful post-merge CI.

## M4-01A weekly reporting architecture

Engineering approved a snapshot architecture with in-app reporting separate from email delivery.

Metrics for a period [S, E) use each task's state at the cutoff, its highest-revision history row with `occurred_at` before the cutoff. A finalized period's cutoff is E. A current period's cutoff is the request instant, while deadline membership still uses the full period.

- Completion activity counts unique tasks with at least one completion in the period, including tasks later reopened or removed.
- Daily activity places each such task on the local day of its latest completion in the period.
- The eligible due cohort holds tasks whose deadline at the cutoff falls in the period. Tasks removed while incomplete are cancelled and excluded. Tasks removed after completion remain and count as completed.
- Completion rate is completed cohort tasks divided by the cohort. On-time rate is on-time cohort tasks divided by the same cohort, so unfinished tasks count against it.
- A task is on time when it is completed at the cutoff and its latest completion is no later than both the deadline at the cutoff and the deadline in effect at that completion, if one existed. Early completions follow the same rule, so extending or shortening a deadline after completion cannot make a late completion on time.
- Overdue at cutoff counts live, incomplete tasks whose deadline at the cutoff is before the cutoff.
- Subject activity groups completion activity by the subject at each task's latest completion. Subject due progress groups the cohort by the subject at the cutoff, using the subject before removal for removed tasks. Names are frozen at finalization; unavailable subjects have no invented name.
- Empty denominators return null and are displayed as N/A.

Finalization takes the owner's profile lock, the same lock every task history write holds while its timestamp is assigned and until it commits, then captures the cutoff and reads history in later READ COMMITTED statements. Periods use canonical UTC start identifiers and are contiguous through timezone changes and daylight saving. Email delivery, scheduling and the `email_deliveries` table are deferred to M4-03. Resend is accepted provisionally with totals-only, opt-in emails, a 24-hour delivery window, immutable retry payloads, lease fencing, consent and recipient checks before each send, and no automatic resend outside the provider's idempotency window. No domain or external service is configured.

## M4-01B weekly reporting database foundation

The migration `supabase/migrations/20261216200000_weekly_reports.sql` adds `weekly_reports`, the restricted reporting functions and the post-lock task insert timestamp. See the [Supabase notes](../supabase/README.md#m4-01b-weekly-reporting-database-foundation) for transaction assumptions, tests and retention limits.

## M4-01C hosted reporting migration

Engineering approved M4-01B at `cb93b9c631901c5b54b632b4eb4620c5f97543e9`. The owner authorized applying only `20261216200000_weekly_reports.sql` to the development project after a clean preflight. Hosted catalog and two-account verification of current-period reports passed, and the public-schema types were regenerated. Finalized snapshots were not exercised on the hosted project because fresh accounts have no completed period and history was not backdated. See the [hosted record](../supabase/README.md#m4-01c-hosted-reporting-migration). Production migrations still require separate authorization.

## M4-02 in-app weekly reports

Engineering accepted M4-01B at `cb93b9c631901c5b54b632b4eb4620c5f97543e9` and M4-01C at `3a37836daffa8b30d4a184f5d70dac85d8c437ab`.

- `/reports` verifies identity before streaming and reads only `get_my_report` and `list_my_reports` through the request-scoped publishable-key client. The database remains authoritative for periods, daily buckets and every metric. The application validates the version 1 contract, including bucket tiling, totals and rate consistency, and shows an error for anything else.
- Periods are addressed by their canonical UTC start in `?period=`. Because periods are contiguous, the next period starts at the current period's end. The functions expose no period list and `list_my_reports` holds only periods already finalized, so the previous period is resolved by requesting the instant one millisecond before the canonical start. Its response supplies the canonical start, and a `22023` rejection marks the account's first period. Resolving an ended period finalizes it, which is deterministic because finalized metrics always use the period end as the cutoff.
- The dashboard's weekly figures use the same current report and summary values as Reports.
- Email delivery is shown as not configured. M4-03 owns email infrastructure.

## M4-02B hosted reports verification

Engineering conditionally accepted M4-02 at `ad40c58767557dba4e36c0fb0e6445abe4031027`. The boundary review found that requesting the current report one second early could show and store the ended period just after a boundary, and could fail for an account created just after one or when the application clock ran ahead. The fix at `80fa1c26ef34def4e78f447eddbc86cb4432de35` moves forward from any final report to its period end and falls back to an earlier instant and then the account's creation instant. It needs no database contract change. On December 17, 2026, the product owner accepted the reports and dashboard visual design and the [hosted reports smoke test](../README.md#m4-02b-execution-and-verification) passed. The owner approved retaining one fictional account until after the 21 December 2026 boundary to verify a naturally finalized report. That check and the account's deletion remain release verification requirements.

## M4-02 closure

M4-02 closed after engineering accepted M4-02B, the protected [PR #10](https://github.com/Samm24TT/unitools-kit/pull/10) squash merge at `7d1f6f0938380b53a68404743fb4f9c4a39c4921` with a tree identical to the approved head `4af9ea7ba457c7b4703a775db47e80897cf0fa7e`, and successful post-merge CI. The naturally finalized report check for the retained fictional account after 21 December 2026 remains a release verification requirement.

## M4-03A weekly email delivery architecture

Engineering approved the email architecture with corrections.

- Resend Free sends the emails. A sending domain is required before any real send. Supabase Cron schedules the work and a Supabase Edge Function is the planned sender.
- Weekly email is opt-in and defaults to off. The database records consent.
- Each email targets 08:00 on the Monday after the period ends, in the reporting timezone of the period that starts at that boundary, with a 24-hour delivery window.
- Emails carry totals only, never task titles, subject names or other student-written text, and reuse the finalized report contract.
- Delivery records are kept for 90 days, as proposed.
- The queue is never processed without authorization. The scheduler issues a short-lived, single-use run token, and no long-lived secret is sent through `pg_net`. Supabase secret keys are privileged credentials kept only in the sender.
- An uncertain send is never retried automatically outside the provider's 24-hour idempotency window. Concurrent idempotent requests are handled separately from mismatched payloads.
- Every provider attempt rechecks the active account, consent and confirmed recipient, and a changed address is never sent the email.
- Provider acceptance is recorded separately from confirmed delivery.

## M4-03B weekly email database foundation

`supabase/migrations/20261217100000_email_deliveries.sql` adds database-enforced consent, a shared report finalizer, `email_deliveries` and the private scheduling, sender and retention functions. No job is scheduled, no provider is configured and nothing is applied to the hosted project. See the [Supabase notes](../supabase/README.md#m4-03b-weekly-email-database-foundation).

## M4-03C hosted email migration

Engineering accepted M4-03B at `f4dda8191a0b94de09e434d08e4686f7d42eda60` for preflight. The owner authorized applying only `20261217100000_email_deliveries.sql` to the development project after a clean preflight. Hosted catalog verification and a full schema fingerprint passed, retained account R was unchanged, and the public-schema types were regenerated. The scheduler's consent-before-lock behavior needs no forward migration, because consent is rechecked before every send. See the [hosted record](../supabase/README.md#m4-03c-hosted-email-migration). No job, sender, provider or domain is configured, and production migrations still require separate authorization.

## M4-03D settings and weekly email template

Engineering accepted M4-03B at `f4dda8191a0b94de09e434d08e4686f7d42eda60` and M4-03C at `bca72b9155635a4ed0e1d59e7019e3ef43ae62a2`.

Settings contract:

- `/settings` verifies identity before streaming, is covered by the session-refreshing proxy with private, no-store responses, and appears in the authenticated sidebar and the mobile More sheet.
- It shows the verified Auth email and the current report's reporting timezone read-only, the existing Light, Dark and System controls, and the weekly email preference. There is no other account management.
- The preference reuses `profiles.weekly_email_enabled`, which defaults to off. The database records the consent instant. The server action reads only the requested on or off value, takes identity from verified Auth claims, and updates only that column for the verified owner.
- Opting in requires the server setting `WEEKLY_EMAIL_DELIVERY=enabled`, checked on the server for every request. Opting out is always allowed. Until delivery is configured, Settings and Reports state that no emails will be sent.
- Before consent, Settings explains Monday delivery at about 08:00 in the reporting timezone, totals-only content, and processing by Resend, a third-party provider in the United States that keeps delivery records for up to 30 days.

Reports show whether delivery is set up, the student's preference, and, for finalized reports, that report's email status from the granted status fields only. Provider acceptance is shown as sent to the email provider, never as delivered, and no identifier, hash, reason or provider error is shown.

Template contract:

- `renderReportEmail` renders the stored version 1 payload into a subject, HTML, plain text and headers, reusing the reporting labels and rate formatting without recalculating any metric. It refuses payloads with any other keys, so student-entered text cannot be included.
- Links are the signed-in report and Settings on a trusted application origin, and an optional one-click unsubscribe URL, which also sets the `List-Unsubscribe` headers. Only HTTPS, or loopback HTTP for previews, without credentials, is accepted. Every dynamic value in HTML is escaped.
- The email uses no images, scripts, remote styles or tracking, a fluid single column of at most 560 px, the monochrome light palette with AA contrast, and Poppins with email-safe fallbacks.
- Output depends only on its inputs, so retries are identical. `REPORT_EMAIL_TEMPLATE_VERSION` names the exact output and is sent as `X-UniTools-Template`. Any change to the rendered output must increment it and be deployed outside Monday delivery windows, because the database refuses a retry whose request differs from the first.
- A server-gated preview at `/preview/email` renders fictional payloads.

On December 17, 2026, the product owner reviewed Settings and the rendered weekly email, including the N/A and plain-text versions, at desktop and mobile widths in Light, Dark and System themes, using a local loopback build with the credential-free fixture and simulated enrollment, and explicitly accepted the visual design.

No email is sent, no token is issued and no provider is configured. Before any future change to the test-only Auth shim, the runner must identify its disposable container explicitly rather than relying only on the absence of published ports.

## M4-03E1 weekly email sender

Engineering accepted M4-03D at `58e0e997545be31dcf644b28f8adf698c1373f3b`, with the product owner's visual acceptance recorded at `8d9d40e7bd4e2bfd2a5c092f212fcc8e21d184fc`.

Sender decisions:

- The sender is the `send-report-emails` Supabase Edge Function. Its logic lives in runtime-neutral modules under `src/lib/email-sender` that reuse the versioned email renderer, so the application, tests and Edge runtime share one implementation. No dependency was added; the function reaches the Data API and Resend with `fetch`.
- Each call is authorized only by the database's single-use run token, so the function's gateway JWT check is off. Callers can send nothing but the token.
- Dry run is the default and never calls the database or a network provider. Live mode needs `EMAIL_SENDER_MODE=live`, `EMAIL_PROVIDER=resend` and every live secret, or it refuses to run.
- The delivery id is the idempotency key, request bodies are byte-identical across retries, and Resend outcomes map onto the database's outcomes, keeping its two 409 categories apart. Rate limits, provider configuration errors and possible outages stop the run, and the remaining claims are recorded as not sent.
- Unsubscribe tokens follow the approved HMAC derivation. Opening the emailed link shows a confirmation page; only its button or the RFC 8058 one-click POST unsubscribes. The page reuses the sign-in page's layout and components.
- Scheduling is proposed, not built: Supabase Cron every 15 minutes runs a dispatcher that posts a run token through `pg_net` only when work is due. It requires a new migration after approval.

On December 17, 2026, the product owner reviewed the unsubscribe confirmation page, its confirmed and invalid-link states and the resulting Settings preference, using a local loopback build with the credential-free fixture and a fictional token, and explicitly accepted the visual design.

Nothing is deployed, no secret, provider or domain is configured, and no hosted data or setting changed. See the [sender record](../supabase/README.md#m4-03e1-weekly-email-sender) for verification and the proposed M4-03E2 procedure.

## M4-03E1 closure

M4-03E1 closed after engineering acceptance, the protected [PR #11](https://github.com/Samm24TT/unitools-kit/pull/11) squash merge at `90227cb539ccfe952c4aea71ee4ad27cc83cd091` with a tree identical to the approved head `ed424fe1e8c504c403380889b8a293417f1a7d11`, and successful post-merge CI. Before the merge, the required check failed once because a browser test server could not bind its port, which lay inside the Linux ephemeral port range; the test ports moved to 31731–31735. Deferred-email attempt counting is a blocker before live email activation. The naturally finalized report check for the retained fictional account after 21 December 2026 remains a release verification requirement.

## SEC-01 December Next.js security maintenance

On December 15, 2026, Next.js published eight advisories, all affecting `>= 16.0.0, <= 16.5.1` and fixed in 16.5.2. SEC-01 reviewed them on December 19, 2026 from the [Next.js repository advisories](https://github.com/vercel/next.js/security/advisories), the 16.5.2 and 16.5.3 release notes and the [Next.js security notice](https://nextjs.org/blog/upcoming-nextjs-security-release-december-2026), against the application at `90227cb539ccfe952c4aea71ee4ad27cc83cd091`, which used the affected 16.5.0.

| Advisory | Severity | Applicability to UniTools Kit |
| --- | --- | --- |
| [GHSA-4f2j-f7g9-g3gf](https://github.com/vercel/next.js/security/advisories/GHSA-4f2j-f7g9-g3gf) (CVE-2026-154798), platform credential disclosure via Server Action redirect chains | High | Not exploitable. It needs Vercel hosting and a Server Action that redirects through an application route to an external origin. Nothing is deployed, and every action and page redirects only to fixed internal paths. Vercel remains the preferred host, so the fix matters before deployment. |
| [GHSA-rq6j-fh97-5944](https://github.com/vercel/next.js/security/advisories/GHSA-rq6j-fh97-5944) (CVE-2026-154808), `distDir` inside a served folder exposes Server Action keys | High | Not applicable. The build uses the default `.next` directory and there is no `public` folder. |
| [GHSA-88fg-wmqf-r2vf](https://github.com/vercel/next.js/security/advisories/GHSA-88fg-wmqf-r2vf) (CVE-2026-154801), automatic HEAD handling of streaming Route Handlers | High | Not applicable. Neither Route Handler streams: the preview email returns a fixed body behind the preview flag, and one-click unsubscribe answers GET and HEAD with a fixed 405. |
| [GHSA-8887-pcm3-cj28](https://github.com/vercel/next.js/security/advisories/GHSA-8887-pcm3-cj28) (CVE-2026-154800), crafted TIFF in Image Optimization | High | Not exploitable. The application does not use `next/image` and serves no same-origin route of user-supplied image bytes. |
| [GHSA-7v27-pfr2-q832](https://github.com/vercel/next.js/security/advisories/GHSA-7v27-pfr2-q832) (CVE-2026-154799), PNG denial of service in Image Optimization | High | Not applicable. No remote image sources are configured, and the optimizer refuses remote URLs. |
| [GHSA-v7pf-f7p7-pj9g](https://github.com/vercel/next.js/security/advisories/GHSA-v7pf-f7p7-pj9g) (CVE-2026-154810), XSS via cross-origin link prefetch | Medium | Not exploitable. The App Router is used, but every `Link` target is a fixed internal path whose query values are URL-encoded, and sign-in ignores external return destinations. |
| [GHSA-v3w4-h9c5-whmh](https://github.com/vercel/next.js/security/advisories/GHSA-v3w4-h9c5-whmh) (CVE-2026-154809), proxy authorization bypass via duplicate query parameters | Medium | Not applicable. The Proxy matches paths only and only refreshes sessions; every protected page and Server Action verifies identity on the server, and RLS enforces ownership. |
| [GHSA-ccxq-p9j9-rxm5](https://github.com/vercel/next.js/security/advisories/GHSA-ccxq-p9j9-rxm5) (CVE-2026-154807), Turbopack font fetching trusts compromised certificate authorities | Medium | Not applicable. Fonts load through `next/font/local`; nothing is fetched from Google Fonts at build time. |

Decisions:

- No advisory was exploitable in the current configuration, so no application code changed. The installed version was nonetheless affected by all eight, and several depend on deployment choices not yet made, so the upgrade is required before deployment.
- Next.js and `@next/eslint-plugin-next` are pinned exactly to 16.5.3, the current stable Active LTS release, which includes the 16.5.2 fixes and adds only backported maintenance. Both releases were published on December 17, 2026 with npm provenance, and pnpm's release-age and supply-chain checks passed. The Node.js 20.9 engine floor, the React 18.2 or 19 peer range and the Playwright 1.51.1 peer floor are unchanged and met. The lockfile changes only the `next`, `@next/env`, `@next/swc-*` and `@next/eslint-plugin-next` versions; no other dependency changed.
- Regression tests pin the conditions above: the default output directory, no image configuration or `next/image`, local fonts only, path-only Proxy matchers, fixed internal redirect targets and non-streaming Route Handlers. Browser tests confirm that repeated query parameters still send anonymous requests to sign-in, that the image optimizer refuses remote URLs, and that a HEAD request to one-click unsubscribe changes nothing.
- On December 19, 2026, GitHub's global advisory database, which `pnpm audit` uses, did not yet list these advisories. Future security reviews check the repository advisories directly.

## SEC-01 closure

SEC-01 closed after engineering acceptance, the protected [PR #12](https://github.com/Samm24TT/unitools-kit/pull/12) squash merge at `de447737cafa59b0205bcc2c68392f8fe1c35459` with a tree identical to the approved head `e9431cc632ed7de88d15ec4ee670670b5692c641`, and successful post-merge CI. Next.js and its ESLint plugin remain pinned to 16.5.3. The December Next.js security requirement is closed; later Next.js security releases are reviewed under the same policies.

## M2-03B invitation acceptance and password recovery

Invited students set their first password, and students who forgot one recover it, through emailed links. The [setup guide](AUTH_SETUP.md) holds the email templates, Supabase settings, SMTP steps and hosted checklist.

- Invitations stay manual in the Supabase Dashboard, and sign-up stays off. The templates link to `/auth/confirm` with the token hash, as the current Supabase server-side guidance describes, so a Dashboard invitation works in a browser that never started the flow.
- Opening a link changes nothing: the page shows only the password form, so mail scanners that follow links cannot use the token up. Only `invite` and `recovery` links are accepted, and the failure message never says why a link failed.
- Submitting the form is one request that checks the password, verifies the token with `verifyOtp` and saves the password for that account. Nothing is kept between requests, so no cookie, session or earlier sign-in can stand in for the link, and a used link cannot be reused. Two earlier drafts were rejected in review. A cookie holding the session id could be forged by anyone who could read the session. A rule that read `recovery` and `invite` from the signed `amr` claim was wrong: upstream `verifyPost` issues every `verifyOtp` session as `otp`, which Supabase also issues for magic links and one-time codes, and an access token stays valid after sign-out, so no later permission can be ended.
- The password is checked before the link is touched, so a rejected form does not use the link up. If Supabase refuses the password afterwards, for example because it matches the old one, the link is used, the half-made session is closed and the page offers a new link. The earlier two-page flow let a student retry but needed state the server could not authenticate.
- Saving a password signs out the account's other sessions. Their refresh tokens are revoked and server-side calls refused, but an access token already issued keeps verifying until it expires.
- The restriction is the application's: Supabase Auth itself accepts a password update from any signed-in session called directly with the publishable key. The Auth settings `require_current_password` and `secure_password_change` are the platform's controls, and the owner must turn them on and verify them in the hosted project. Upstream treats `otp`, magic link and recovery sessions alike when it decides whether the current password is needed, so the session an emailed link creates is exempt.
- A password needs 8 characters and at most 72 bytes, the most the Auth service hashes. Saving it signs out the account's other sessions.
- Reset requests give one response for every address, including refusals and rate limits from Auth, which can occur only for real accounts. Only a failure to reach Auth is reported differently. The application passes no redirect and reads none from a request.
- The link pages send no referrer, are marked noindex and are not cached. No service-role key is involved, and the existing session refresh, RLS and ownership checks are unchanged.
- The credential-free Auth fixture plays verification as `otp` sessions, recovery requests, password changes and scoped sign-out, and keeps an issued access token verifying after its session ends. Unit tests cover the actions and browser tests both flows and each failure.
- Nothing hosted changed: no template, redirect URL, SMTP setting, email or domain.
- Live weekly report emails are deferred until after the initial private beta. The sender stays undeployed, and the deferred-attempt blocker still applies before they are enabled.

## M2-03B closure

M2-03B closed after engineering approval, the protected [PR #13](https://github.com/Samm24TT/unitools-kit/pull/13) squash merge at `0cbf2af9cb54b8e88f01c5a04b4cba6221c9b840` with a tree identical to the approved head `55117ffa848e7799948d46389f8f163c3c912a6d`, and successful post-merge CI. The hosted checklist in the [setup guide](AUTH_SETUP.md) remains a requirement before beta.

## M5 product branding and beta readiness

The product owner approved the M5 specification on December 19, 2026, in two pull requests. M5-01 covers the brand, shared defects, Dashboard and Tasks. The second covers the landing page, the remaining pages, the privacy notice, onboarding and feedback.

Approved direction:

- The name is AnyWeek in text and `anyweek` only in the logo, beside the AW monogram. The tagline is "Less stress. More progress." The favicon is the tile version, because the full monogram blurs at 16 px.
- Light mode stays monochrome with black primary buttons. Indigo `#4F46E5` marks the brand, focus, the current page, today and progress. The dark palette is unchanged.
- Weekly report emails stay disabled and deferred. Account deletion is handled on verified request during the beta.

M5-01 decisions:

- A task is ticked complete with a checkbox on Tasks and the dashboard. Both use the existing `mutateTask` action and its revision check, so a stale tick is refused and the row refreshes. Unticking returns the task to pending, as Reopen did. A ticked row stays in place until the filters or page change, so it can be undone and keeps keyboard focus.
- The dashboard groups open tasks as Overdue, Today and Next 7 days, five at most in each. The last group keeps the M3-01 window of today and the next six local calendar days. The weekly figures sit under their reporting period's title, because that Monday-based period and the rolling window differ. They come from the report function; the dashboard computes no weekly metric itself.
- Due today counts open tasks whose deadline is still to come today. An earlier deadline today is overdue.
- Dates read as Today, Tomorrow, Yesterday or a calendar day, with a 12-hour clock, in the workspace timezone. The server passes the instant it rendered to the browser so both agree, and a tab reopened on a later local day reloads its data.
- Completed tasks are collapsed on Tasks. Search, filters, sorting and subject links work as before.
- Sign-out moved from every page into the account menu, and into More on phones. The saved theme and sidebar keys keep their original names so no preference is lost.
- Loading skeletons sit inside each page's existing Suspense boundary. Route-level `loading.tsx` files are not used, because they would start streaming before the identity check and replace its HTTP redirect.
- The weekly email template is version 2, because the product name is part of its output. The `X-UniTools-Template` header keeps its name as a technical identifier. The sender remains undeployed.

On December 19, 2026, the product owner reviewed M5-01 in a local loopback build with the credential-free fixture and fictional data, and explicitly accepted the visual design.

M5-01 closed after engineering approval, the protected [PR #15](https://github.com/Samm24TT/unitools-kit/pull/15) squash merge at `4c8b2e207bbfdef474c2fa99b81d66f75e2d205e` with a tree identical to the approved head `6e970d4ee1eb6b91631aedd202f2023409585312`, and successful post-merge CI.

M5-02 decisions:

- Details only the owner can supply, such as the contact address, domain, host and data region, live once in `operator` in [`product.ts`](../src/lib/product.ts). Values starting with `TODO-` are placeholders, and a unit test keeps them out of every other source file. They are public, so the contact address must be a dedicated one. PR #16 was merged while they were still placeholders, so the rule is that the application must not be opened to students while any detail is a placeholder or unconfirmed.
- The landing page leads with the approved headline and a sample week. The sample is fictional, lives in memory, makes no request and stores nothing. It follows the report rules and has weekdays instead of dates, so it does not go stale. It shows the planner's real day layout, not the prototype's hourly grid, which the application does not have.
- The privacy notice at `/privacy` describes what the application stores today. Any change to stored data, processors or retention must update it.
- Getting started lists three steps, ticked from the student's own subjects, tasks and events. Dismissal is stored in the browser, which avoids a migration.
- Below 768 px the planner shows one day, starting with today, behind a day strip. Saving an event shows the day it starts on. Selecting an event opens its editor.
- Weekly email enrollment is closed while delivery is not configured. A student who opted in earlier still sees the state and can turn it off, and unsubscribe links are unchanged. Reports show email delivery only to such a student or when a delivery record exists.
- Reports draw daily completions as a bar chart with the same figures as text for assistive technology. No metric changed.
- Removing a subject now says how many planner events it leaves behind, and does not claim there are none when the planner cannot be read.
- Signed-in pages are titled and excluded from search indexes. The landing page and privacy notice can be indexed.
- Planner entries use indigo for classes, blue for study sessions and a dashed neutral edge for deadlines, each with a text label.

On December 19, 2026, the product owner accepted the M5-02 visual design and confirmed two commitments in the privacy notice:

- A deletion request must come from the account's own email address and be confirmed by reply. Deletion finishes within 7 days, set by `deletionDays` in `product.ts`.
- Students can ask for a copy of their data and are told before a privacy change that affects them.

The protected [PR #16](https://github.com/Samm24TT/unitools-kit/pull/16) was squash merged at `ace7d7ee7664e16da04b8fb44d96be8071981031` with a tree identical to its head `50516e7aedc256c1f35c021e35d41a329703f2a6`, and post-merge CI succeeded. It was merged before an independent engineering review was recorded. That review came later, with PR #17, as recorded below.

## M5-02 follow-up

On December 20, 2026, the product owner chose the beta services: Vercel Hobby, a separate Supabase Free project in Singapore, Gmail SMTP for invitations and password recovery, the operator name Samuel, the contact address `anyweek.support@gmail.com` and the proposed address `anyweek-app.vercel.app`, at RM 0 per month. Weekly report emails stay deferred until after the beta. None of it had been created or verified at that point; the [deployment plan](DEPLOYMENT.md) tracks each check.

- Details that nobody has checked against a real account are listed in `unconfirmed` in `product.ts`. Public pages mark them "to be confirmed", and the privacy notice says it is a draft, without an effective date, until the list is empty.
- Emailed links carry the token after `#` instead of in the query, because Vercel's request logs include query parameters. This replaces the M2-03B link format before any template was configured. Verification, the single request and the failure messages are unchanged. The page now needs JavaScript to read the link.
- Closing an event returns focus to the entry that was opened. An event that spans days appears once per day, and focus could go to a day hidden on phones.
- `vercel.json` turns off automatic Git deployments, so approving a merge never approves a deployment. Functions run in Singapore, near the planned database, on the Node.js 22 line that CI tests.
- The privacy notice now mentions Supabase's sign-in records, email sent to the support address, and handling outside Malaysia.
- The landing page sample counts completion activity as real reports do: each task completed at least once, on its latest completion day, even if it is open again. Rates and overdue counts use the current status.

On December 20, 2026, independent engineering acceptance was granted for PR #16 and for [PR #17](https://github.com/Samm24TT/unitools-kit/pull/17) at `9b7e5cc608ab2591ba1b29b3dfc69edb4d820f1d`, after the review's one correction, to the sample report, was made and accepted. M5-02 closed after the protected PR #17 squash merge at `b21a4b9fc85fcc2b105da6cd97dd57d1bbd311a3`, with a tree identical to its head `39fcee6e3569d184438c448e89db5411a59a7a54`, and successful post-merge CI.

This acceptance covers the code only. Production readiness and the qualified privacy review remain open, and the application must not be opened to students until every check in the [deployment plan](DEPLOYMENT.md) is complete.

## M6 production database

On December 20, 2026, the owner created `anyweek-prod`, a production project on Supabase Free that is separate from `unitools-kit-dev`. This completes M6-01. A read-only preflight confirmed its region, Singapore (`ap-southeast-1`), PostgreSQL 17.12 and an empty database.

The owner then authorized applying exactly the four approved migrations to it, which completes M6-02. History, schema, row-level security, permissions and triggers passed read-only checks, and the database holds no users or application data. The development database and retained account R were not touched. See the [production record](../supabase/README.md#m6-02-production-database-migration).

- Production migrations are applied from an export of the reviewed commit whose checksums are verified first, because a Windows checkout can change line endings. The target is always named explicitly, and the CLI stays linked to development.
- Each future production migration still needs its own preflight and authorization.

On December 20, 2026, the owner configured the authentication settings and Gmail SMTP, which a read-only comparison confirmed, and both email templates, and deployed the application to Vercel. The owner then confirmed invitation acceptance, sign-in and sign-out, password recovery with the old password refused, and two-account isolation in the interface. An invitation landed in spam.

On December 21, 2026, retained account R's naturally finalized report on `unitools-kit-dev` matched its documented figures and stayed unchanged after a later task change. Engineering accepted the hosted finalization, metrics and immutability results. Final reports now also show when they were finalized. See the [README record](../README.md#m4-02b-execution-and-verification).

Later on December 21, 2026, engineering accepted these results, and the owner decided the rest of M6's open points:

- Authentication on production passed the checks the beta needs, including a reset that changed only its own account and ended its other sessions, a refused used link, a direct password update refused with `current_password_required`, and no tokens or passwords in Vercel or Supabase logs. Four checks are deferred until after the beta, as the [technical debt](TECHNICAL_DEBT.md) lists.
- Invitations can land in spam. The owner accepted this for the private beta; students are told beforehand to check spam. A verified sending domain fixes it after the beta.
- A read-only isolation script with ordinary sessions passed 32 checks on production. Four stored-report checks and two email checks stay unverified.
- Backups: an encrypted export every week and before every migration, kept 28 days on the owner's encrypted laptop and an offline USB drive, which Google Drive replaced on December 24, 2026, as below. The [backup and recovery runbook](BACKUP.md) and its scripts passed on fictional data, including the official Auth migrations, `auth.identities`, effective privileges and the purge of restored sessions. A restore without the saved privileges would have let anyone call the email sender's functions, so restores always apply `acl.sql`.
- Sent authentication emails and resolved requests are deleted from the AnyWeek mailbox each month once they are more than 30 days old. The privacy notice now states this and the 28-day backup retention.
- An automated accessibility pass found no issues, and the retention review found nothing beyond the two privacy statements above.
- Account R was deleted from `unitools-kit-dev`, and read-only counts found nothing left.
- The production account used to check the operator's own sign-in is permanent and is never used for deletion tests. Deletion is tested with a fictional account.

On December 24, 2026, a production backup passed all 16 of its checks and all 54 checks of the isolated local restore test, with the scripts merged in [PR #21](https://github.com/Samm24TT/unitools-kit/pull/21). Read-only checks before and after found the production data, permissions and temporary login roles unchanged. The owner then changed where the second copy is kept:

- Google Drive replaces the offline USB drive. The original stays on the owner's BitLocker-protected laptop.
- Only the encrypted `.gpg` file and its `.sha256` checksum may be uploaded, and only by the owner, by hand.
- The 28-day retention is unchanged and covers both copies. Drive keeps deleted files in Trash for 30 days, so expired copies are deleted there permanently.
- Google now also stores student data, in encrypted form, and can take longer than 28 days to clear deleted files from its own systems. The draft privacy notice states both, for the qualified review.
- Existing backups are kept until the owner confirms that the Google Drive copy is verified.

A read-only investigation the same day found that the Auth audit table in the production database is empty, which does not prove that writing to it was never on. Supabase's own Auth logs show us events with email addresses for 24 hours on the Free plan, and how long Supabase keeps them after that is not verified. In a local rehearsal, password reset records survived an account's deletion with its internal ID, so they stay potentially identifiable. The draft privacy notice now separates account data, security logs and encrypted backups. [Security](SECURITY.md#account-deletion) records the evidence and the open questions.

Between December 24 and 26, 2026, the owner completed these checks:

- The Google Drive copy of the tested backup matched the original exactly. With the owner's approval, the two earlier backups, which could not be restored, were then deleted.
- The hosted settings were checked, and the reviewed `main` at `36c733f6a9f636916b909c5841567aebad116595` was deployed and passed its signed-out and signed-in smoke tests. The [deployment plan](DEPLOYMENT.md#2-vercel-project) records the settings and the version to roll back to.
- Writing Auth audit logs to the production database is off. Whether it was ever on is not known.
- The fictional test account was deleted on production. Of its data only one password reset record was left, as documented, and the operator's own account did not change. The first comparison flagged one more removed row, the sign-in method record of the deleted account's own session, which names the session instead of the account. Its removal was expected, and the check now follows session IDs.

This is not an approval to launch. These requirements stay open, and no student may be invited until they are complete:

- The qualified privacy review, including its retention questions, and the privacy effective date.
- Confirmation of the contact mailbox. The host and email provider have since passed their documented checks.
- A look at the sign-in limits on production, which was added on December 29, 2026, because M6 covers rate limits and no check of them is recorded.
- Confirmation that the Google account for backups meets the [runbook's requirements](BACKUP.md#copying-a-backup-to-google-drive).
- The owner's approval to go live.

The [deployment plan](DEPLOYMENT.md#3-before-the-first-invitation) holds the current list.

### Private beta privacy decisions

On December 26, 2026, the product owner decided:

- The beta is for students aged 18 or over, by invitation only. Each student confirms their age in writing before being invited. AnyWeek never asks for a date of birth, an identity card or a student card.
- The privacy notice is reviewed by a qualified person in English and Bahasa Malaysia, and both versions go on the same page. The review does not assume that a free or small service is exempt from Malaysian data protection law.
- The launch waits for that review. The notice takes effect on the day its final version is deployed.
- Requests for a copy or a correction are answered within 21 days, subject to exceptions in law. Accounts are deleted within 7 days, as before.
- Age and consent emails are kept while the account exists, subject to the review.
- The notice names "Samuel, Operator of AnyWeek" until the review settles whether a full legal name is needed. A phone number is published only if it is required, and then a dedicated one.
- Duplicate subject names and simultaneous text edits are deferred to M7. M7A did not include them, so they are reviewed in M7B.

The public notice does not contain these changes yet. The final M6 pull request adds them after the review.

### Private beta plan and sign-in limits

On December 29, 2026, the product owner:

- approved the four-week [beta plan](BETA_PLAN.md) as written, including the reply within three days and the goals. It starts with one or two adult students and grows to 5–10. The owner chooses a teaching week after M6 closes;
- accepted, for this private beta, that students [share the sign-in limits](TECHNICAL_DEBT.md) of the application's servers. The review of the code the same day showed that a refused session refresh also signs a student out, and the owner accepted that too, for 5–10 students. The risk must be reassessed before AnyWeek expands beyond the private beta. Which address production shows to Supabase stays unverified until production evidence confirms it;
- asked for a local test before settling this. It showed that a refused refresh can also [lose typed text](TECHNICAL_DEBT.md). A fix is recommended there and is not approved or implemented;
- kept M6 open until the qualified privacy review is complete and the owner explicitly approves the launch.

### Simplified scope

Later on December 29, 2026, the product owner reset the priorities. AnyWeek is a free, non-commercial hobby project for learning, personal use, a portfolio and 5–10 adult friends, within RM 30 per month. Simplicity, usability and learning come first. Security, data isolation, encrypted backups and account deletion stay. Where this differs from the decisions above, it replaces them:

- A lawyer's review was this project's own rule, not a legal requirement we found, and no longer blocks the launch. The [open legal questions](SECURITY.md#open-legal-questions) stay on record.
- The privacy notice is short, in English and Bahasa Malaysia on one page, and shows when it was last updated instead of an effective date. It is no longer a draft, so the `unconfirmed` list is gone. It describes sign-in records without saying whose IP address they hold. It gives no phone number.
- Friends confirm that they are 18 or over and agree to the notice in one [message](BETA_PLAN.md#joining-message), also in a chat app. The beta plan has no formal targets.
- Restore tests follow changes to the database or the backup scripts, and come before migrations, not after every weekly backup. The emails of an account are deleted within 30 days after it, instead of every month.
- When Supabase refuses a session refresh because of a rate limit, the browser keeps its session and the request counts as signed out. Task and subject forms keep the typed text when a save fails, except after a conflict, where it would hide a newer version. A failed database call without an error code is no longer reported as saved.

## M7A timetable improvements

On December 26, 2026, the product owner split M7: M7A improves the timetable, using fictional data only, and M7B is the private beta. M6 stays open independently and still blocks M7B. The owner approved the M7A-01 design the same day.

M7A-01 decisions:

- The dashboard shows today's planner events above the tasks, each in one group: now, next, later today or finished. An event is under way from its exact start and finished from its exact end. The next class takes the only tinted block. Once no class is left, the next other event takes it.
- The groups follow the device's clock while the page is open and when a tab is shown again, and midnight loads the new day once. These changes are silent and leave focus alone. The line under the title is the workspace's current day in full. It comes from the server with the day's tasks and events, so all of them change together, even when the planner cannot be read.
- On a 390 px phone the first task aims to start within 340 px, and never lower than 360 px while the schedule is collapsed. Phones therefore show one event under way and the next one, with the rest behind "Show all". When several are under way, "+N more" beside the first opens them, and its end time stays while the title keeps a readable width. When there is one to show, "Nothing else is due today" is hidden visually on phones but stays available to assistive technology.
- The dashboard's planner read is not retried, because the client's retries hold the page for about 7 seconds and the tasks wait for it. The student sees a message with Retry instead.
- The event form asks for one date and two times. "Ends on another day" adds an end date. The end time starts empty, so the form never guesses how long a class lasts. The server action, its validation and the saved data are unchanged.
- Students write a room in the description, which the next class shows. A separate field would need a migration. Events are not opened or edited from the dashboard.

### M7A-02 weekly repeating events

The owner approved the database design on December 26, 2026 and, after a local prototype, a database-only pull request on December 27. The interface follows in a separate pull request, whose specification the owner approved the same day.

- A series has an end date and at most 26 occurrences. The form, the server action, the functions and the table all enforce the limit. Each occurrence is one row. Extending a series is deferred.
- An event moved on its own keeps its time when the rest of the series changes. The database computes this from a stored regular slot instead of a flag that a writer sets, because the released application knows nothing about series and would leave a flag wrong.
- "This and later ones" gives every selected event the new weekday, start and length in its own local week. Moving a regular event by whole weeks moves the later ones by as many weeks, as for a semester break.
- When the edit starts from an event that was itself moved, that event takes exactly the entered time, and later events stay in their own weeks, so an unusual date never drags them along. If its time was not changed, only the changed fields other than the time apply to later events. An option to use its time for later events was left out.
- Overlaps are shown before saving, with "Save anyway", for single events as well. The check compares the final times with the student's other events and with each other, leaves out the stored times of the events being saved, and reports only overlaps that the save creates.
- A series that was completely removed can be created again by a repeated request. This is accepted as temporary [technical debt](TECHNICAL_DEBT.md).
- Creation goes through a function too, because the unique index alone would let a repeated request fill the places of removed events. It also fails if any event was silently not saved.
- Production gets the migration before the application pull request is merged, so that `main` can be deployed at any time. The migration needs its own approval, a fresh backup and a passed restore test. Without it the planner and today's schedule cannot be read. All of this was done on December 28, 2026, and the application deployed then passed its checks on the new schema; see the [production record](../supabase/README.md#m7a-02-production-migration).

Interface decisions:

- The choice between "Only this event", the default, and "This and later ones in the series" sits in the form above Save. There is no "all events": students open the first event and choose the later ones. Turning an existing event into a series, other patterns and resetting a moved event are deferred.
- "Later" follows the original order, never the date. An event moved to another week keeps its place, so it can be affected although it now happens before the opened event, and an earlier one is left out although it now happens after it. The form and the removal dialog name those events.
- Later events receive only the fields the student changed.
- Counts and dates come from the events that exist now, never from the original number. The interface therefore never says "3 of 14". Nothing is renumbered or filled in after a removal, and an event that is the only one left looks like any other.
- "Save anyway" confirms the complete set of overlaps and every time being saved, also the overlaps folded away after the first five. If either differs when the server checks again, nothing is saved and the student sees the new list.
- When a stored event is newer than the one shown, nothing is saved. Fields the student changed keep their text, the others take the newer value, and each says what happened. The form keeps the version it was opened with until then, so a second press can never overwrite a change the student has not seen. Date and times count as one field.
- The same submission of a series is saved once. The form gives a series a new identifier after any change, so a repeat is always the same series.

## Proposed engineering decisions

| Proposal | Intended use |
| --- | --- |
| Zod | Server-side input validation. |
| Resend | Weekly report email delivery. |

M2 engineering review will choose how to persist reliable task lifecycle information. The [product requirements](PRODUCT_REQUIREMENTS.md) list feature details to settle before implementation.

## Unresolved infrastructure questions

- The beta services run on free plans, at RM 0 per month. Hobby is limited to personal or non-commercial use, so any future charge needs a different plan and a new check against the RM 30 monthly cap.
- Select an authenticated scheduler with enough frequency for delivery near 8 AM across user timezones. Verify retry handling and operational limits.
- Gmail delivery of invitations and password recovery was verified on production by December 21, 2026. Before weekly emails, verify report provider requirements for sender verification, quotas, and delivery reconciliation.
