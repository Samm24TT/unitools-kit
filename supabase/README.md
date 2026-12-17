# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

[Supabase](https://supabase.com) is an open source Postgres development platform.

## M2-04B database foundation

The local test runner requires `psql` and a disposable PostgreSQL database with Supabase Auth schemas, roles, and the foundation migration applied. It connects to TCP loopback only, using port 54322 by default or `UNITOOLS_TEST_DB_PORT`. Use private local client configuration for authentication. Run `pnpm exec node supabase/tests/run-foundation.mjs`. The first suite rolls back its fixtures. The concurrency suite uses separate sessions with committed fictional fixtures and deletes those fixtures afterward. Never forward a hosted database through this test port.

### M3-03B planner database foundation

`migrations/20261216100000_planner_events.sql` adds `public.planner_events`. It is additive: existing tables, policies, triggers and functions, including `remove_subject`, are unchanged. The runner now also runs `tests/planner.sql`, which rolls back, and planner concurrency checks with committed fictional fixtures that it deletes afterward.

The suites cover anonymous denial, owner create, read, update and delete, cross-account isolation, foreign subject rejection, managed columns, title and description limits, infinite, impossible, reversed, zero-length and over-limit timestamps, exactly 168 hours across a daylight-saving change, revision advancement and stale writes, overlap, multi-row rollback, weekly boundaries, 167- and 169-hour local weeks, subject removal with a task and an event, a forced failure that rolls back the whole removal, deactivation, and account deletion. Concurrency checks cover update, delete and assignment waiting on the profile lock, stale delete and update races without timeouts, subject removal against assignment, the foreign key action taking the profile lock, and deactivation.

Deviations from the M3-03A proposal:

- Planner writes use a new `lock_planner_owner` statement trigger instead of reusing `lock_owner_before_write`. When an account is deleted inside a request that carries that user's identity, the profile row is deleted before the cascades reach `planner_events`, and the existing function would raise `42501` and abort the deletion. The new function skips the lock only when the caller's profile no longer exists. RLS rejects every direct write in that state.
- The title check rejects any leading or trailing whitespace, including tabs and newlines, which is stricter than the space-only trimming checks on tasks and subjects.
- The update trigger also preserves `created_at` and keeps `revision` and `updated_at` unchanged on no-op updates, including privileged writes.

On December 16, 2026, the full runner passed on a disposable `public.ecr.aws/supabase/postgres:17.12.0.006` container that published no ports, after both migrations were applied in order. Set `UNITOOLS_TEST_DB_CONTAINER` to a running local container name to send `psql` through `docker exec` on machines without a host `psql`. Without it the runner still uses TCP loopback. A rolled-back negative control confirmed that reusing `lock_owner_before_write` for planner events makes account deletion fail with `42501` when the request carries the deleted user's identity. The container and its volume were removed afterward.

Optimistic concurrency is enforced by the application, which filters edits and deletes on the expected revision. The database advances the revision on every meaningful change but does not require clients to supply one, so a client calling the Data API directly can overwrite or delete its own newer change. RLS confines any such effect to that account. Requiring revisions in the database would mean replacing direct update and delete grants with revision-checked functions.

### M3-03C hosted planner migration

On December 16, 2026, engineering approved the local implementation at `17c29ac3acf2fdcf73230f57f5befdc045b9bac2` and the owner authorized applying only `20261216100000_planner_events.sql` to `unitools-kit-dev`.

Preflight confirmed the approved commit and a clean tree, a single `unitools-kit-dev` project in `ap-northeast-1` on PostgreSQL 17.12 whose reference matched the linked project and the application URL, hosted history containing only `20261215100000`, and zero Auth users, identities, profiles, subjects, tasks, history rows, storage objects and buckets. A read-only fingerprint of columns, constraints, policies, function bodies, triggers, indexes, table and column privileges and client function execution matched a fresh local database with only the foundation migration, so no schema drift was present. The only difference was `service_role` execution on the four public functions, which local images grant through default privileges. The migration file was byte-identical to the approved commit, and the dry run listed only the planner migration.

After `supabase db push`, history listed both migrations. Read-only catalog checks confirmed RLS and the single active-profile policy, all twelve constraints including `on delete set null (subject_id)` and the 168-hour limit, the four indexes, both triggers, select and delete plus the six editable column grants for `authenticated`, no `anon` access, and no client execution of the new functions or the private schema. The complete hosted fingerprint then matched a fresh local database with both migrations applied.

The owner created two email-confirmed fictional accounts and entered their passwords privately into a temporary local script that used only the publishable key and ordinary sessions. All 48 checks passed: anonymous denial, creation with a same-owner subject and read-back, default kind and owner, rejection of unknown kinds, untrimmed or over-length titles, over-length descriptions, zero-length, reversed, infinite and over-limit timestamps and an impossible date, acceptance of exactly 168 hours and of overlap, managed-column protection, no-op updates, revision advancement for each editable field, stale update and delete, cross-account isolation, rejection of foreign subjects in both directions, subject removal that kept the task and the event with a cleared subject and an advanced event revision, owner deletion with the expected revision, and deactivated reads and writes. After the owner deleted A, A's still-unexpired access token read, updated and deleted nothing and could not insert, so the planner lock trigger's skip path did not widen access. Read-only counts then showed only B's records.

A short follow-up reactivated B and, in B's ordinary session, created a task and an event under B's subject and removed the subject. A read-only query confirmed the task history `created` then `subject_detached`, both events kept without a subject at revision 2, and no remaining subjects. After the owner deleted B, counts of users, identities, sessions, profiles, subjects, tasks, history rows, planner events and stored objects were all zero.

`src/lib/supabase/database.types.ts` was regenerated from the verified hosted schema. The change adds only `planner_events`. Generated insert and update types list every column, but the database rejects writes to the managed columns.

### M4-01B weekly reporting database foundation

`migrations/20261216200000_weekly_reports.sql` adds `weekly_reports`, `public.get_my_report(timestamptz)`, `public.list_my_reports(timestamptz, integer)` and internal reporting functions. It also adds a `BEFORE INSERT` trigger on `tasks` that stamps `created_at` and `updated_at` from `clock_timestamp()`. Previously inserts used `now()`, the transaction start, which could precede the profile lock. No other existing object changes.

Transaction assumptions:

- Every task history timestamp is assigned while the owner's profile row lock is held, and the lock is held until commit. Statement triggers take the lock before row triggers stamp inserts and updates, and the lifecycle functions take it first.
- `get_my_report` requires READ COMMITTED. It takes the profile lock, captures the cutoff with `clock_timestamp()`, and reads history in later statements, each with a fresh snapshot. Any writer with an earlier timestamp has committed, and any later writer is stamped after the finalizer commits.
- Each task's state is its highest revision with `occurred_at` before the cutoff. Revisions and timestamps advance together under the row and profile locks.
- `set_profile_timezone` takes the same lock and only schedules changes after the request, so it cannot alter a finalized period.
- Periods are clipped to schedule entries. A transition period after a change runs to the first Monday midnight in the new timezone at least 84 hours later, or to the next change if sooner. No duration or bucket-count constraint is imposed. Daily buckets are local days clipped to the period.

`tests/reports.sql` scripts exact history for a Kuala Lumpur week and checks every metric: reopening, repeated completion, removal after completion, cancellation, early and late completion, deadlines extended and shortened after completion, deadlines moved in and out, overdue carry-over, undated tasks, changes after the cutoff, another account, subject attribution before removal and an unavailable subject. It also checks provisional reports with future deadlines, request validation, bounded pagination, snapshot immutability after later history and renames, authorization, deactivation, cascades, `local_day_start` parity with the application, 167- and 169-hour weeks, skipped and repeated midnights, 8-, 159-, 160- and 176-hour transition periods, partial first days, and a year of contiguous periods. The runner adds cross-session checks for a writer committing across the cutoff, an insert from a transaction started before finalization, finalization and scheduling in both orders, concurrent finalization, REPEATABLE READ rejection and account deletion.

On December 16, 2026, the full runner passed on a disposable `public.ecr.aws/supabase/postgres:17.12.0.006` container with no published ports. A rolled-back negative control showed that without the new trigger a task inserted later in a transaction records history at the transaction start. A mutated expectation made the reports suite fail, confirming assertions run. The container was removed afterward.

### M4-01C hosted reporting migration

On December 16, 2026, engineering approved M4-01B at `cb93b9c631901c5b54b632b4eb4620c5f97543e9` and the owner authorized applying only `20261216200000_weekly_reports.sql` to `unitools-kit-dev`.

Preflight confirmed the approved commit and a clean tree, a byte-identical migration file, the single `unitools-kit-dev` project in `ap-northeast-1` on PostgreSQL 17.12 whose reference matched the linked project and the application URL, hosted history containing only `20261215100000` and `20261216100000`, and zero Auth users, identities, sessions, profiles, subjects, tasks, history rows, planner events, storage objects and buckets. The read-only schema fingerprint matched the hosted fingerprint recorded after M3-03C in all nine components, so no drift was present. The dry run listed only the reporting migration.

After `supabase db push`, history listed all three migrations. Read-only catalog checks confirmed that the hosted source of all eight new functions matches the migration file, RLS with only the active-owner select policy, all eleven constraints including the profile cascade, the three unique indexes, `select` as the only table privilege for `authenticated` and none for `anon` or `PUBLIC`, client execution of only `get_my_report` and `list_my_reports`, no access to the internal functions or private schema, an empty search path on every function, `security definer` only on `get_my_report`, the `stamp_task_insert` trigger on `tasks` and the `reject_report_update` trigger.

The owner created two email-confirmed fictional accounts and entered their passwords privately into a temporary local script that used only the publishable key and ordinary sessions. All 59 checks passed:

- Anonymous denial of both functions and the table.
- An empty current Kuala Lumpur week: provisional status, a 168-hour period from a local Monday midnight containing the cutoff, local dates, seven daily buckets, zero counts and null rates.
- Rejection of null, infinite, future and pre-account periods, of `max_count` 0 and 53 and of an infinite cursor.
- Denial of direct report inserts, updates and deletes and of the internal functions and private schema.
- Server-stamped, equal task insert timestamps.
- Ten tasks created, completed, reopened, removed, re-dated and re-subjected through the ordinary API, giving the expected live metrics: 6 completions, a due cohort of 7 with 4 completed and 2 on time, rates 0.5714 and 0.2857, 2 overdue, all completions in today's bucket, subject activity by the subject at completion with a removed subject shown as unavailable without a name, and subject due progress by the subject before removal.
- Live recalculation after a late completion and after reopening it.
- No stored or listed reports after repeated current-period requests.
- Cross-account isolation, invalid timezone rejection, and a timezone change and revert that left the current period unchanged.
- After deactivation, B could not request a report or change timezone and read nothing, while A was unaffected.
- After the owner deleted A, A's still-unexpired token could not request or list reports.

After the owner deleted B, counts of users, identities, sessions, profiles, subjects, tasks, history rows, planner events, weekly reports, storage objects and buckets were all zero.

Hosted coverage excludes finalized snapshots. Fresh accounts have no completed period, because every earlier period ends before the account was created and is rejected, and hosted history was not backdated or fabricated. Finalization, stored-snapshot reuse, immutability, pagination of stored reports and the cross-session finalization races are covered only by the local M4-01B suites.

`src/lib/supabase/database.types.ts` was regenerated from the verified hosted schema. The change adds only `weekly_reports`, `get_my_report` and `list_my_reports`. Generated insert and update types exist for `weekly_reports`, but the database grants clients only `select`.

### M4-03B weekly email database foundation

`migrations/20261217100000_email_deliveries.sql` adds the email delivery foundation. It schedules no job, makes no network call and configures no provider.

- Consent. `weekly_email_enabled` remains the only client-writable email column and defaults to off. A trigger sets `weekly_email_consented_at` when it turns on and clears it when it turns off, a check keeps the two consistent, and nothing else may set it. Opting out or deactivating cancels every queued email.
- Shared finalizer. The body of `get_my_report` after its checks and lock moved unchanged into `unitools_private.report_at`. `get_my_report` keeps the same checks, lock and order, and `unitools_private.finalize_report_for` reaches the same body for the scheduler by locking the owner's active profile by id. This covers report reads only; privileged task writes remain separate technical debt.
- Records. `email_deliveries` holds one row per finalized report with an immutable totals-only payload, the 08:00 target, a deadline 24 hours later, a status, attempt count and times, a five-minute lease, and the provider message id once accepted. Accepted, delivered and bounced are distinct states. A trigger keeps identity, payload, recipient and timing fixed, writes hashes and the provider id once, and allows only forward status changes. Students may read only `id`, `report_id`, `status`, `scheduled_for`, `accepted_at`, `delivered_at` and `created_at` of their own rows.
- Scheduling. `run_report_email_scheduler` visits every opted-in active owner with a confirmed address. An owner is due from the first 08:00 local time at or after the boundary of their most recently ended period, in the timezone of the period starting there, for 24 hours. It finalizes that report through the shared finalizer and queues one email, skipping periods before the account and reports already emailed or purged. Failures for one owner do not block the others.
- Sender protocol. The scheduler issues a random run token, storing only its hash, valid once for five minutes. `claim_report_emails` consumes it and claims up to 25 due emails one locked row at a time with `SKIP LOCKED`, counting each claim as an attempt and returning the current address for that attempt only. `prepare_report_email` runs just before the provider call: under a share lock on the profile it rechecks the active account, consent and a confirmed address whose hash matches the one recorded at scheduling, records the request and unsubscribe hashes on the first attempt, and refuses any retry whose request differs. `complete_report_email` records the outcome under the lease: accepted, a definitive rejection, an idempotency mismatch (never retried), a rate limit (certainly not sent), a concurrent request with the same key, or an uncertain result. Retries use the same key with backoff of 5, 15, 45 and 90 minutes, at most five attempts. Once any attempt may have reached the provider, including an expired lease, retries stop at the earlier of the deadline and 23 hours after the first attempt, and the email closes as `unconfirmed` instead of being resent outside the provider's 24-hour idempotency window.
- Unsubscribe. The sender derives each unsubscribe token; the database stores only its hash, for a year, independent of delivery records. `unsubscribe_report_emails` is callable without a session, returns nothing, and turns the preference off. It writes data, so the Data API refuses it on a read-only GET.
- Retention. `purge_report_emails` deletes finished records after 90 days and leaves a per-report tombstone, so the scheduler can never requeue a purged report. It also removes expired unsubscribe tokens and old run tokens.
- Permissions. Every function has an empty search path. Only the four sender functions run with the owner's rights, and only `service_role` may call them; `service_role` has no direct access to delivery tables or the private schema. Only the unsubscribe function is callable by `anon` and `authenticated`.

Race assumptions:

- Concurrent senders never claim the same email, and a sender whose lease expired cannot prepare or complete it.
- An opt-out that commits before the pre-send check makes the check wait and cancel the email. An opt-out that commits after the check passes cannot recall that email, which may then be accepted by the provider. Every queued email is cancelled.
- An account deleted during a send loses its records by cascade; a message the provider already accepted cannot be recalled.

`tests/email.sql` covers database consent and its column protection, parity between scheduler and student finalization for identical history, scheduling windows in Kuala Lumpur, New York on both sides of daylight saving, Kolkata's half-hour offset and a change from Kuala Lumpur to London, run token expiry and reuse, the happy path through acceptance, delivery and bounce, every provider outcome, the idempotency window, certain-failure retries up to the deadline, stale leases, a changed address, bounded attempts, consent withdrawal before and after claim, deactivation, an unconfirmed address, changed requests, student-readable columns, permissions and search paths, unsubscribe after purge, retention without requeue, and account deletion. The runner adds concurrent claims, both orders of an opt-out against the pre-send check, the isolation requirement of the scheduler's finalizer, read-only unsubscribe refusal and a deletion cascade.

The base database image has an older Auth table without `email_confirmed_at`, which hosted Supabase Auth and current local Supabase stacks provide. `tests/auth-shim.mjs` decides what the runner may do: it leaves any database that already has the column untouched, refuses to alter a database reached over TCP, and adds the column only inside a container that publishes no ports, as the image's local superuser. A container whose port listing cannot be read counts as publishing ports.

On December 17, 2026, the full runner passed on a fresh disposable `public.ecr.aws/supabase/postgres:17.12.0.006` container with no published ports, after all four migrations were applied in order. Earlier runs caught two defects that are fixed: the opt-out trigger lacked the rights to cancel queued emails when a student opted out, and a locking loop prefetched rows so one sender could lock emails it did not claim. A negative control that removed the idempotency-window cutoff made the uncertain-send scenario fail. The containers were removed afterward.

### M4-03C hosted email migration

On December 17, 2026, engineering accepted M4-03B at `f4dda8191a0b94de09e434d08e4686f7d42eda60` for preflight, and the owner authorized applying only `20261217100000_email_deliveries.sql` (SHA-256 `738c68cc8ebf3f7b9395ccdd24c79b1eecc78d978ad945e5bcb82977d626bf5b`) to `unitools-kit-dev`.

Preflight confirmed the reviewed commit and a clean tree, the single `unitools-kit-dev` project in `ap-northeast-1` on PostgreSQL 17.12 matching the linked project and the application URL, hosted history containing exactly the three approved migrations, and no existing object with any of the new names. `pg_cron` and `pg_net` were not installed. The function owner, `postgres`, can read `auth.users.email` and `email_confirmed_at`. A read-only fingerprint of columns, constraints, policies, triggers, indexes, table and column privileges, function bodies and client function execution matched a fresh local database with the three approved migrations, so no drift was present. The dry run listed only the email migration.

After `supabase db push`, history listed all four migrations. Read-only catalog checks confirmed that all 29 new or replaced function bodies match the file and have an empty search path; that only the five entry points, the opt-out trigger and the unchanged `get_my_report` run with the owner's rights; that only `service_role` may call the four sender functions and anyone may call unsubscribe; RLS with the single select policy on `email_deliveries`, select on its eight status columns as the only student access and no other role's table access; no client access to the private schema or its three tables; the consent column readable but not writable by students and its check constraint; 20 constraints, 6 indexes and 3 triggers; and no delivery, token or tombstone rows. The complete hosted fingerprint then matched a fresh local database with all four migrations.

Retained account R was checked read-only before and after the apply, without exposing personal information. Before: one fictional account with one identity, a confirmed address and an active profile, one subject, five tasks, twelve history rows, no planner events, no stored reports and weekly email off. After: counts, settings and content fingerprints of the account, profile, subject, tasks and history, covering every original timestamp, were identical, and its new consent instant is empty. No report function was invoked for R. Its naturally finalized report check after 21 December 2026 remains open.

`src/lib/supabase/database.types.ts` was regenerated from the verified hosted schema. The change adds only `email_deliveries`, `profiles.weekly_email_consented_at` and the five public entry points, and contains no credentials. Generated insert and update types list every column, but the database grants students only select on the status columns and no other table access.

Review findings resolved in this stage:

- The scheduler reads consent before it takes the profile lock. An opt-out that commits while the scheduler waits for the lock runs before the email exists, so the email is queued. Consent is rechecked at claim and immediately before sending, so the email follows the student's choice at send time: cancelled if they stay opted out, sent if they opt back in before the sender runs. No email can reach a student who is opted out when it would be sent, and a deactivated account fails the lock and is never queued. No forward migration is needed. The runner reproduces both outcomes.
- `get_my_report` is executable only by `authenticated` on the hosted project. Local images also grant it to `service_role`, because their default privileges grant every new public function to `anon`, `authenticated` and `service_role`, whereas hosted defaults grant new functions only to `postgres`. `service_role` belongs to no user role, and `get_my_report` refuses callers without a user identity.
- The runner's plain TCP mode failed against a standard local Supabase stack, where `postgres` does not own `auth.users`. It now skips the shim when the column exists.

Unsubscribe token requirements for the sender:

- Each token must carry at least 256 bits of unpredictability from a cryptographically secure random source.
- Every retry of one email must send an identical request, and the database keeps only hashes, so the sender cannot recover a random token later. Derive each token as the unpadded base64url encoding of HMAC-SHA-256 over the delivery id with a 256-bit key generated by a cryptographically secure random generator and held only as a sender secret. This gives a stable 43-character token per email.
- The database stores only the SHA-256 hash of the token text, for a year, independent of delivery records. The raw token appears only in the email's unsubscribe link and `List-Unsubscribe` header. It must never be logged, stored, or sent as provider metadata.
- The database accepts tokens of 32 to 128 characters and cannot verify their randomness, so the sender is responsible for strength.
- Only a POST may unsubscribe. A page reached by GET must not call the function.
- Rotating the key does not affect links already sent, but a retry of an email prepared under the old key would fail as `request_changed`, so rotate it outside delivery windows.

On December 17, 2026, the full runner passed twice on one fresh disposable container with no published ports after all four migrations were applied: the first run added the Auth column and the second left it untouched. Pointing the runner at a missing container failed before any change. The container was removed afterward.

### M2-04C hosted review and apply

1. In the Dashboard, confirm `unitools-kit-dev` in the approved Tokyo region (`ap-northeast-1`), its exact project reference, PostgreSQL version (`SHOW server_version_num`), and recovery options under **Database → Backups**. The M2-04C preflight verified PostgreSQL 17.12. Compare the reference privately against the application Project URL and the CLI project listing.
2. In an existing authorized owner session, set `$devRef` explicitly. Run `pnpm exec supabase migration list "--remote=$devRef"` and `pnpm exec supabase db push "--remote=$devRef" --dry-run`. Resolve unexplained history or schema drift before proceeding. Rehearse the actual SQL and a forced migration failure on an isolated local database.
3. On Free, arrange an authorized logical backup if existing data needs protection. Verify its scope, including Auth dependencies, keep it outside Git, and rehearse restore on an isolated target. After a failed transactional migration, inspect schema and history before retrying. For a committed defect, review a forward repair. Never reset hosted data or repair migration history as a shortcut.
4. After separate apply approval, run `pnpm exec supabase db push "--remote=$devRef"`. Recheck history and verify ownership isolation using two fictional accounts with ordinary sessions. Run the destructive test fixtures only on a disposable local database. Generate types from the verified development target with `pnpm exec supabase gen types typescript --schema public "--remote=$devRef"`. Review before saving. Production migrations require separate authorization.

### M2-04C execution and verification

The owner authorized the single foundation migration on the URL-matched Tokyo development project. The dry run listed only `20261215100000_database_foundation.sql`. A read-only history query confirmed `20261215100000` as the sole applied migration. Catalog checks confirmed RLS on all four tables, the ownership policies, representative column grants, same-owner foreign keys, restricted mutation functions, and an enabled Auth provisioning trigger.

User A received a default profile through backfill. User B, created afterward, received a default profile through the Auth trigger. Ordinary publishable-key sessions passed profile ownership, subject and task writes, cross-owner read and write isolation, cross-owner subject reference rejection, anonymous denial, managed-column protection, and direct-history denial. Completion, repeated and stale transitions, reopening, subject detachment, and task removal also passed. A read-only inspection found that the removed task had cleared text and subject fields and retained all six expected historical revisions.

The owner deleted A first. Only B's Auth identity, profile, subject, task, and creation revision remained, and B's task and subject values were intact. After deleting B, read-only counts confirmed zero Auth users, identities, sessions, subjects, tasks, profiles, history rows, and stored objects. No production infrastructure was modified.

The public-schema types live in `src/lib/supabase/database.types.ts` and are used by the browser, server, and session-refresh clients. The schema migration remains the source of truth for grants and invariants.
