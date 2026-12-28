# AnyWeek

AnyWeek is an English-language student productivity web app for INTI university students. The repository keeps its original name, `unitools-kit`. The initial private beta is for 5–10 students aged 18 or over and starts once the [remaining checks](docs/DEPLOYMENT.md#3-before-the-first-invitation) are complete. The app will be free initially, with possible future monetization and a maximum operating budget of RM 30 per month.

## Status

The application is deployed at [anyweek-app.vercel.app](https://anyweek-app.vercel.app) with sign-in, dashboard, tasks, subjects, planner with weekly events, reports and settings. No student has been invited yet. M6, production readiness, is still open. The [roadmap](ROADMAP.md) records each milestone.

## Repository and licensing

The owner approved public source visibility on December 8, 2026 for [Samm24TT/unitools-kit](https://github.com/Samm24TT/unitools-kit). Application registration is invite-only, and production student data is private and access-controlled.

Copyright remains with the respective rights holders. The project has no open-source license grant. GitHub’s terms permit viewing and forking a public repository. Other reuse is subject to applicable copyright and existing third-party license obligations. [GitHub’s repository licensing guidance](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository)

## Approved MVP

- Invite-only email and password authentication, with manual invitations through Supabase, login, logout, and password recovery.
- Dashboard with today's tasks, upcoming deadlines, overdue tasks, and weekly progress.
- Task management with deadlines and priorities, academic subject management, and a weekly calendar combining task deadlines and scheduled events.
- Historical weekly reports in the app and optional automated report emails on Monday at approximately 8 AM in the user's timezone.
- Profile settings, timezone configuration with `Asia/Kuala_Lumpur` as the default, and account deletion. In the private beta, Settings opens an email asking us to delete the account, and an operator does it. Self-service deletion must be built before registration opens more widely.
- Responsive, mobile-first interface.

AI, payments, subscriptions, collaboration, native mobile apps, and advanced academic tools are outside the MVP.

## Technology

The approved stack is Next.js App Router, React, strict TypeScript, Tailwind CSS, Supabase Auth, PostgreSQL with Row Level Security (RLS), pnpm, and GitHub. The application will be a modular monolith. Prettier, Vitest, and Playwright are configured locally. GitHub Actions runs automated verification. Zod and Resend are proposed additions. The beta runs on Vercel Hobby and Supabase Free at RM 0 per month. Hobby allows only personal or non-commercial use, so charging students would need another plan.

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
| Next.js and its ESLint plugin | 16.5.3 |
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

## Hosted Supabase development

Use the dedicated `unitools-kit-dev` project on Supabase Free in Tokyo (`ap-northeast-1`), as approved by the product owner. Verify the organization is on Free and match the project reference before using it. Use fictional development data and keep any future production project separate. Free projects can pause after inactivity and have no automatic backups. [Supabase pricing](https://supabase.com/pricing)

Copy only the Project URL and publishable key from the Dashboard Connect dialog into ignored `.env.local`, using the variable names in [.env.example](.env.example). Keep tracked examples empty and restart Next.js after changes. The landing page and fictional preview work with both variables unset.

In Authentication settings, disable public sign-ups and anonymous sign-ins. Keep administrative creation and invitations available. Configure the development site URL for the actual local origin, such as `http://localhost:3000`. Add exact callback URLs when those routes exist. [Supabase Auth settings](https://supabase.com/docs/guides/auth/general-configuration)

For the password smoke test, use Dashboard Authentication ? Users to create an email-confirmed fictional account and delete it afterward. Use the publishable-key client to check API access, rejection of public and anonymous sign-in attempts, password sign-in, invalid-password rejection, verified claims, and session refresh. Keep the temporary login private. This flow sends no email. The built-in sender only sends to project team addresses and is limited to two emails per hour. [Supabase Auth email testing](https://supabase.com/docs/guides/auth/testing-auth-flows)

Local Supabase remains optional. The existing CLI configuration and local volumes are retained. The Windows Docker Desktop bridge published wildcard ports despite its loopback option. Only start a local stack where every published host listener can be verified as loopback. Stop with `pnpm exec supabase stop` to retain data.

## Hosted authentication UI smoke test

With hosted development configured, start the app on loopback and open `/login`. Ask the owner to create an email-confirmed fictional account in the development Dashboard. Enter its temporary password privately in the masked form. Verify wrong-password rejection, successful sign-in to `/dashboard`, redirection from `/login` while signed in, persistent access after reload, and return to `/login` after sign-out and a direct dashboard revisit. Have the owner delete the temporary account. Keep the password out of shell arguments, logs, and test artifacts.

Invitation and recovery emails, migrations and row-level security were verified later, as the [setup guide](docs/AUTH_SETUP.md) and [Supabase notes](supabase/README.md) record. The manual accessibility review is still [open](docs/TECHNICAL_DEBT.md).

## Hosted task smoke test

This check is separate from required CI and needs owner participation. It uses the already-migrated `unitools-kit-dev` project and applies no migration. Use two owner-created, email-confirmed fictional accounts, A and B, in separate private browser sessions. Enter passwords privately and keep them out of shell arguments, logs and artifacts.

1. Persistence. As A, create a task with a description, high priority and a deadline within the next week. Reload and confirm every field, including the deadline shown in the profile timezone. Edit the title and deadline, then reload again.
2. Lifecycle. Start, complete and reopen the task. Confirm the dashboard's active, in-progress, completed and overdue counts after each step, and confirm the task appears in upcoming deadlines only while it is not completed.
3. Stale revisions. Open `/tasks` for A in two tabs. Complete the task in one tab, then select Start in the other. Confirm the stale message and the refreshed status.
4. User isolation. In B's session, confirm A's task is absent from `/tasks` and the dashboard counts. Create a task as B and confirm it is absent for A.
5. Removal. Remove A's and B's tasks with confirmation and confirm they stay absent after reload.
6. Cleanup. Have the owner delete both fictional accounts in the development Dashboard. Record the date, commit and results in the pull request without credentials or account identifiers.

### M3-01 execution and verification

On December 15, 2026, the owner-assisted smoke test ran a loopback production build of `3b14b778c3ee224325e82e2ca7c4146983f47b58` against `unitools-kit-dev`. No migration, dependency, or infrastructure change was made. The owner created two email-confirmed fictional accounts and entered both passwords privately. The development project held only those two users.

- Persistence and display. Account A created five tasks covering high and low priorities, a description, no deadline, an overdue deadline, and both edges of the upcoming window. All fields persisted after reload, and deadlines displayed at the entered Asia/Kuala_Lumpur wall-clock times. An edit to title, description, priority, and deadline persisted after reload.
- Lifecycle and statistics. Start, complete, and reopen persisted. Dashboard counts matched the task list after each step. The upcoming list included 23:59 on the seventh local day, excluded 00:00 on the eighth day, and excluded overdue and completed tasks.
- Workspace controls. Deadline, priority, and newest-first sorting, status and priority filters, case-insensitive title search, the no-match state, the loading state, and blank-title validation behaved as specified. The rejected form kept its input and wrote nothing. Confirmed removal persisted.
- Stale revisions. In two tabs, repeating the same reopen from an outdated tab was accepted idempotently without a new revision. A stale completion and a stale deadline edit were rejected with the refresh message, and neither was written.
- History. A read-only SQL Editor query confirmed the expected contract. The edited task recorded created, edited, and four status changes with no revision for the idempotent replay or the rejected requests. The removed task had cleared text and retained its created and removed revisions. Untouched tasks kept a single created revision.
- Isolation. Account B saw none of A's tasks or counts, and B's task was absent for A. From B's session, completion, edit, and removal requests targeting one of A's task identifiers were all rejected as unavailable, and A's task was unchanged.
- Cleanup. The owner deleted A first. Read-only counts showed only B's user, identity, profile, task, and creation revision. After deleting B, counts of users, identities, sessions, profiles, subjects, tasks, history rows, and stored objects were all zero.

Subjects were not exercised because subject management is outside M3-01. The accepted title- and description-only last-write-wins limitation was not exercised. The December Next.js security review remains mandatory before deployment or real-student onboarding.

## Hosted subject smoke test

This check is separate from required CI and needs owner participation. It uses the already-migrated `unitools-kit-dev` project and applies no migration. Run a loopback production build of the reviewed commit. Use two owner-created, email-confirmed fictional accounts, A and B, and enter passwords privately.

1. Persistence and validation. As A, try a blank name and confirm the validation message. Create two subjects, reload, rename one, and reload again.
2. Association. Create tasks in each subject and one without a subject. Move a task between subjects by editing it. Complete one task. Confirm the per-subject total, open, completed and progress values on `/subjects` and the dashboard, and use View tasks to open the filtered task list.
3. Removal. Remove a subject that has tasks and confirm the explanation in the confirmation. After reload, confirm the subject is gone and its tasks remain without a subject.
4. History. Ask the owner to run a read-only SQL Editor query that shows a `subject_detached` revision for each detached live task and no task rows referencing the removed subject.
5. User isolation. As B, confirm A's subjects and counts are absent. From B's session, attempt to rename or remove one of A's subjects and to create a task referencing it, and confirm each is rejected without changing A's data.
6. Cleanup. Have the owner delete A and then B and confirm with read-only counts that no users, identities, sessions, profiles, subjects, tasks, history rows or stored objects remain. Record the date, commit and results without credentials or account identifiers.

### M3-02 execution and verification

On December 16, 2026, the owner-assisted smoke test ran a loopback production build of `6c383bb62991d162a5dee58a06199d871f857fce` against `unitools-kit-dev`, after the required Verify application check passed on [PR #8](https://github.com/Samm24TT/unitools-kit/pull/8). No migration, dependency, or infrastructure change was made. The owner created two email-confirmed fictional accounts, A first and B second, entered both passwords privately, and confirmed they were the only users.

- Validation and persistence. A blank name and a 121-character name submitted past the browser limit were rejected, kept for correction, and not written. A name with surrounding spaces was saved trimmed. Two subjects and a rename persisted after reload.
- Association and statistics. Tasks were created in each subject and without a subject, one task was moved between subjects by editing, and one was completed. `/subjects` and the dashboard showed total, open, completed and progress values of 1, 0, 1 and 100% for one subject and 2, 2, 0 and 0% for the other. View tasks opened `/tasks` with the matching subject filter, and a link to a removed or foreign subject fell back to all subjects.
- Removal and history. The removal confirmation stated that two tasks would remain without a subject. After removal, both tasks remained live without a subject. A read-only query confirmed no task referenced the removed subject, a `subject_detached` revision for each detached task, an `edited` revision for the subject change, and an unchanged revision for unrelated tasks.
- Isolation. B saw none of A's subjects, tasks, or dashboard values. From B's session, a rename and a removal targeting A's subject were rejected as unavailable, and a task referencing A's subject was rejected by the same-owner constraint without creating a task. A read-only query before cleanup showed A's subject name, four tasks, and eight history rows unchanged.
- Cleanup. The owner deleted A first. Counts showed only B's user, identity, profile, subject, task, and creation revision. After deleting B, counts of users, identities, sessions, profiles, subjects, tasks, history rows, and stored objects were all zero.

Duplicate subject names and last-write-wins concurrent renames are accepted for the MVP and were not exercised. The December Next.js security review remains mandatory before deployment or real-student onboarding.

## Hosted planner smoke test

This M3-03E check is separate from required CI and needs owner participation. It uses `unitools-kit-dev`, where the planner migration is already applied, and applies no migration. Run a loopback production build of the reviewed commit. Use two owner-created, email-confirmed fictional accounts, A and B, and enter passwords privately in the browser.

1. Week view. As A, open Planner from the sidebar and from the mobile bar. Confirm the current week, Previous week, Next week and This week, and that `?week=2026-02-30` falls back with a notice.
2. Events. Create a class, a study session and an overlapping event, an overnight event, and a multi-day event. Try an end before the start and a duration over 168 hours, and confirm the messages keep the input. Reload and confirm placement and local times.
3. Edit and remove. Move an event to another day and confirm the sheet reports the save, then remove an event with confirmation and reload.
4. Deadlines. Create tasks with deadlines in the week, complete one, and confirm both appear on the planner, the completed one struck through, and that a deadline opens Tasks.
5. Subjects. Associate an event with a subject, remove the subject, and confirm the event remains without a subject.
6. Stale changes. Open the same event in two tabs, save in one, then save and remove in the other, and confirm both are rejected with the refresh message.
7. Isolation. As B, confirm A's events and deadlines are absent, and that B's event is absent for A.
8. Timezone. If the owner changes A's profile timezone with `set_profile_timezone`, confirm events keep their instants and show new local times.
9. Cleanup. Have the owner delete A and then B and confirm with read-only counts that no users, identities, sessions, profiles, subjects, tasks, history rows, planner events or stored objects remain. Record the date, commit and results without credentials or account identifiers.

### M3-03E execution and verification

On December 16, 2026, the owner reviewed and ran the smoke test against a loopback production build of `c73b035ca38aa9db537211421a240b4dc8b22bcc` on `unitools-kit-dev`, after the required Verify application check passed on [PR #9](https://github.com/Samm24TT/unitools-kit/pull/9). No migration, dependency, or infrastructure change was made. The owner created two email-confirmed fictional accounts, A first and B second, and entered both passwords privately. All application operations used ordinary signed-in sessions.

- Visual acceptance. The product owner reviewed the planner at mobile and desktop sizes in Light, Dark and System themes, including the agenda, the seven-column week, week navigation and the add and edit sheets, and explicitly accepted the visual design.
- Week view. Planner opened from the desktop sidebar and the mobile bar with the current week, today marked, and This week current. Previous and Next moved one week, and `?week=2026-02-30` fell back to the current week with a notice.
- Events. An end before the start and a duration over 168 hours were rejected with specific messages that kept the title, type and start. A class with a subject and description, an overlapping study session, an overnight event and a three-day event persisted after reload on the correct local days with continuation labels.
- Edit and remove. Moving an event to another day kept the edit sheet open with the saved status and returned focus to the event's Edit button. A confirmed removal persisted after reload.
- Deadlines. A pending and a completed task deadline appeared on their local days from tasks, the completed one struck through and labelled, and a deadline opened Tasks.
- Subjects. Removing a subject kept its associated event with the subject cleared.
- Stale changes. In two tabs, a removal and an edit based on an older revision were rejected with the refresh message, and the latest values remained.
- Timezone. Changing A's profile to Europe/London through `set_profile_timezone` kept every event's instant and moved displayed times eight hours earlier, including the overnight event becoming a single-day event.
- Isolation. B saw none of A's events, deadlines or timezone. B's edit and removal requests targeting A's events through tampered forms were rejected, and A's events were unchanged. B's event was absent for A.
- Cleanup. A read-only snapshot showed A's four events at the expected revisions and B's single event. After the owner deleted A, only B's user, identity, profile and event remained. After deleting B, counts of users, identities, sessions, profiles, subjects, tasks, history rows, planner events and stored objects were all zero.

The subject removal confirmation counts only tasks, so it reported "It has no tasks" for a subject linked to a planner event. The event was preserved as designed; the wording is recorded as technical debt.

## Hosted reports smoke test

This M4-02 check is separate from required CI and needs owner participation. It uses `unitools-kit-dev`, where the reporting migration is already applied, and applies no migration. Run a loopback production build of the reviewed commit. Use two owner-created, email-confirmed fictional accounts, A and B, and enter passwords privately in the browser. Do not backdate or fabricate history.

1. Navigation. As A, open Reports from the desktop sidebar and from the mobile bar, and confirm the current period is marked Live with an as-of time, Current period is current and Next period is unavailable.
2. Empty account. Before creating tasks, confirm zero completions, N/A completion and on-time rates with the explanation, zero overdue, seven daily rows and empty subject sections.
3. First period. Confirm Previous period is unavailable and the first-period note appears, because the account has no earlier period.
4. Live figures. Create subjects and tasks with deadlines earlier and later in the current period. Complete some before and after their deadlines, reopen one, remove a completed one, move a deadline out of the period, and remove a subject with a completed task. After each step, confirm completions, due progress, both rates, overdue count, the daily row for today, completions by subject at completion and due progress by subject, and that the removed subject shows as Removed subject without a name.
5. Dashboard. Confirm the dashboard's This reporting period figures match the Reports summary after each change.
6. Links. Open `/reports?period=last-week`, a future instant and an instant before the account was created, and confirm the accessible messages and the link back to the current report.
7. Email. Confirm Email delivery reads Not configured and nothing implies automatic delivery.
8. Layout. Review mobile and desktop widths in Light, Dark and System themes, and move between periods with the keyboard.
9. Isolation and access. As B, confirm none of A's figures appear. Signed out, confirm `/reports` redirects to sign-in.
10. Cleanup. Have the owner delete A and then B and confirm with read-only counts that no users, identities, sessions, profiles, subjects, tasks, history rows, planner events, weekly reports or stored objects remain. Record the date, commit and results without credentials or account identifiers.

Fresh accounts cannot reach a finalized period. Naturally finalized hosted reports remain outstanding: keep a fictional development account through at least one complete period, then open the ended period and confirm the Final label, the finalized time, unchanged figures after later task edits, the Finalized reports list and Next period navigation, before deleting the account.

### M4-02B execution and verification

On December 17, 2026, the smoke test ran against a loopback production build of `80fa1c26ef34def4e78f447eddbc86cb4432de35` on `unitools-kit-dev`, after the required Verify application check passed on [PR #10](https://github.com/Samm24TT/unitools-kit/pull/10). No migration, dependency, email or infrastructure change was made. The owner created three email-confirmed fictional accounts, A, B and the retained account R, and entered every password privately. All data changes used ordinary signed-in sessions, either the owner in the browser or a temporary local script using only the publishable key, and nothing was backdated.

- Visual acceptance. The product owner reviewed Reports and the dashboard at desktop and mobile widths in Light, Dark and System themes and explicitly accepted the visual design.
- Navigation and empty account. Reports opened from the sidebar and the mobile bar. Before any tasks, A's current Kuala Lumpur week of 14–20 December was Live, with zero counts, N/A rates and their explanation, seven daily rows, empty subject sections, Previous and Next unavailable, the first-period note, and Email delivery reading Not configured.
- Live figures. A late completion, an on-time completion, an overdue task, a completion then reopening, a removal after completion, a deadline moved out of the period and a subject removal each changed the live report as specified. The final figures were 5 completions, 3 of 5 due tasks completed and 2 on time, rates of 60% and 40%, 1 overdue, all 5 completions in Thursday's row, completions by subject Fictional Physics 2, Removed subject 2 and No subject 1, and due progress Fictional Physics 2 of 2 with 1 on time, No subject 0 of 2 and Removed subject 1 of 1 with 1 on time. The removed subject appeared without a name. No current report was stored.
- Dashboard. The dashboard's This reporting period figures matched the Reports summary, and its overdue count matched the task statistics.
- Links and keyboard. `?period=last-week` reported an invalid link, and a future instant and an instant before the account reported that no report exists, each with a link to the current report. Keyboard activation reached the current report, the loading status was announced and focus was visible.
- Isolation and access. B's report, subjects and tasks contained nothing of A's. Signed-out requests were refused by the database, and `/reports` returned an HTTP redirect to sign-in with `private, no-store`.
- Cleanup. After the owner deleted A and then B, read-only counts showed only R's user, identity, profile, subject, five tasks and their history, and no weekly reports, planner events or stored objects.

The retained fictional account R exists only to verify a naturally finalized report after the 21 December 2026 boundary. It holds one subject and five tasks created on 17 December: a quiz completed on time and later assigned the subject, an essay completed and immediately reopened and still pending with a deadline on 19 December, an undated reading completed, a lab completed before its deadline, and a late lab completed after its deadline. Its expected finalized report for 14–20 December is 5 completions, 4 due tasks with 3 completed and 2 on time, rates of 75% and 50%, 1 overdue at the period end, completions by subject No subject 5, and due progress for the subject 1 of 1 with 1 on time and No subject 2 of 3 with 1 on time. After the boundary, open that period, confirm Final and these figures, change a task and confirm the snapshot is unchanged, then have the owner delete R and confirm with read-only counts that nothing remains. Its credentials and identifiers are not recorded here.

On December 21, 2026, after the boundary, R was unchanged: one subject, five tasks, twelve history rows and no stored report. The owner signed in privately to a loopback production build on `unitools-kit-dev`, and the first page load of that ordinary session stored the snapshot for 14–20 December at 12:07 PM Kuala Lumpur time. Its figures and the page matched every expected value above: 5 completions, all on Thursday, 3 of 4 due tasks completed and 2 on time, rates of 75% and 50%, 1 overdue, and the expected subject groups. The page showed Final, the Finalized reports list and working Previous and Next links. Completing the pending essay through the same session added one history row; the snapshot stayed a single row with identical content and finalization time, and the page still showed the same figures. Final reports did not show their finalization time, so they now do, in the reporting timezone, and the same check on R showed 12:07 PM. Engineering accepted the finalization, metrics and immutability results. R is kept until engineering accepts that change; its deletion check above is still open.

Engineering accepted the change, and on December 21, 2026 the owner deleted R. Read-only counts found no rows left in Auth, application, private email or storage tables, which closes the retained-account check.

## Settings and weekly email preview

Settings lives at `/settings` and needs a signed-in student. Weekly email enrollment stays disabled unless the server sets `WEEKLY_EMAIL_DELIVERY=enabled`, which must wait until the email sender is configured and approved. Students who already opted in can always opt out.

To preview locally without credentials, use two terminals. `NEXT_PUBLIC_` values are embedded during `pnpm build`, and variables set in the process take precedence over `.env.local`, so set the fictional values in the same terminal before building and keep them for `pnpm start`. In the first terminal, start the fictional Supabase fixture:

```powershell
node tests/fixtures/auth-server.mjs
```

In the second terminal, set the fictional environment, build, then start the app on loopback:

```powershell
$env:NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:31733'; $env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_localFictionalFixtureKey'; $env:ENABLE_UI_PREVIEW = 'true'; $env:NEXT_TELEMETRY_DISABLED = '1'
```

```powershell
pnpm build
```

```powershell
pnpm start --hostname 127.0.0.1 --port 3000
```

Sign in at `http://127.0.0.1:3000/login` with the fixture's fictional account `fictional@example.com` and password `fixture-password`, then open Settings from the sidebar or the mobile More sheet. To see enrollment open, also set `$env:WEEKLY_EMAIL_DELIVERY = 'enabled'` before `pnpm start`; it is read at run time, so it needs a restart but not a rebuild. The rendered email is at `http://127.0.0.1:3000/preview/email`, with `?sample=empty` for a period with N/A rates and `?format=text` for the plain-text part. Both use fictional data only, and the preview returns 404 unless `ENABLE_UI_PREVIEW=true`. Never set `ENABLE_UI_PREVIEW` or use the fixture account on a deployment. Rebuild in a fresh terminal before using the hosted settings in `.env.local` again.

## Formatting and testing

The required `pnpm verify` workflow runs with Supabase variables unset. It uses no Docker engine, Supabase credentials, or running database. Hosted development smoke checks are separate.

Run `pnpm format` to apply Prettier to code and configuration. Markdown planning files retain their existing formatting. Run `pnpm format:check` to check formatting without writing files.

Install the pinned Chromium browser once per Playwright upgrade, then run the full verification workflow.

```powershell
pnpm exec playwright install chromium
pnpm verify
```

Vitest discovers Node.js tests in `tests/unit`. Playwright discovers browser specs in `tests/e2e` and launches isolated preview-disabled and preview-enabled production servers on `loopback ports 31731 and 31732`. The browser scripts build the application before starting the server. `pnpm verify` uses that build for its browser step. Playwright writes ignored artifacts to `test-results/playwright` and its HTML report to `playwright-report`.

| Script | What it does |
| --- | --- |
| `pnpm format` | Apply Prettier formatting. |
| `pnpm format:check` | Check Prettier formatting. |
| `pnpm test` | Run Vitest once. |
| `pnpm test:watch` | Run Vitest in watch mode. |
| `pnpm test:e2e` | Build and test the production app in Chromium. |
| `pnpm test:e2e:ui` | Build and open Playwright UI mode. |
| `pnpm verify` | Check formatting, lint, types, unit tests, production build, and browser tests. |

Database and Edge runtime checks are separate and need Docker. Apply all migrations in order to a disposable `public.ecr.aws/supabase/postgres:17.12.0.006` container that publishes no ports, then run the suites with its name, in this order. The last one also uses `public.ecr.aws/supabase/edge-runtime:v1.81.0` and `ghcr.io/supabase/postgrest:v16.7` on a temporary internal network without internet access. See the [Supabase notes](supabase/README.md#m4-03e1-weekly-email-sender).

```powershell
$env:UNITOOLS_TEST_DB_CONTAINER = "<disposable-container>"
node supabase/tests/run-foundation.mjs
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON supabase/tests/run-sender.mjs
node supabase/tests/run-sender-runtime.mjs
```

The planner series suites start and remove their own databases. See the [Supabase notes](supabase/README.md#m7a-02-planner-series-database).

```powershell
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON supabase/tests/planner-series/run.mjs
```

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
- [Invitation and password recovery setup](docs/AUTH_SETUP.md)
- [Beta deployment preparation](docs/DEPLOYMENT.md)
- [Private beta plan](docs/BETA_PLAN.md)
- [Backup and recovery](docs/BACKUP.md)
- [Technical debt](docs/TECHNICAL_DEBT.md)
