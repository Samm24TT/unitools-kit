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

### M4-03E1 weekly email sender

M4-03E1 adds the sender's code only. Nothing was deployed, no secret or provider was configured, no hosted setting or data changed and no email was sent. Dry run is the default.

Layout:

- `functions/send-report-emails/index.ts` is the Edge Function entry point. It only passes requests and environment to the shared handler.
- `src/lib/email-sender/` holds the runtime-neutral sender: `handler.ts` (request contract and configuration), `sender.ts` (live and dry runs), `database.ts` (the three sender functions over the Data API), `providers.ts` (Resend adapter, dry-run provider and outcome mapping), `unsubscribe.ts` and `encoding.ts`. They use only Web-standard APIs and reuse the versioned renderer in `src/lib/report-email.ts`. Every relative import in that graph names its `.ts` file, which the Edge runtime requires and `allowImportingTsExtensions` permits in the application.
- `config.jsonc` declares the function with `verify_jwt` off, because each call is authorized by the database through its single-use run token.
- `functions/.env.example` lists the placeholder secrets.
- `proposals/report_email_dispatch.sql` is the proposed cron dispatcher. It is not a migration.

Request contract. The function accepts only a POST whose JSON body is exactly `{"run_token": "<64 hex characters>"}`. Any other method, media type, field or token shape is refused before any database or provider call. Callers cannot name recipients, accounts, reports, content, batch sizes or modes. In live mode `claim_report_emails` consumes the token, and an unknown, expired or used token returns 401. Responses carry counts only and are not cached.

Live run:

1. Claim up to `EMAIL_BATCH_SIZE` (default 10, at most 25) due emails under five-minute leases. Each claim returns the current confirmed address for that attempt only.
2. For each email, render the stored totals-only payload with the versioned template, derive the unsubscribe token and build the exact Resend request: the body in a fixed key order and the delivery id as `Idempotency-Key`. An email whose payload the template refuses or whose address cannot be sent to is recorded as a definitive rejection (`provider_rejected`) without contacting the provider.
3. Call `prepare_report_email` with the request and unsubscribe hashes. Only `true` lets the request reach the provider. The database rechecks the lease, active account, consent and recipient, and refuses a retry whose request changed.
4. Send, pacing calls at least 250 ms apart, which is within Resend's default 10 requests per second.
5. Record the outcome with `complete_report_email`. The database owns backoff, attempt limits, deadlines and the idempotency window.

After a rate limit, a provider outage or misconfiguration, or 90 seconds, the run stops starting sends. It records the rest as not sent (`rate_limited`), so they retry with backoff rather than waiting for their leases to expire, which the database would treat as uncertain. Because the database counts each claim as an attempt, each deferred email uses one of its five attempts. This is a blocker before live email activation: live sending must not be enabled until a reviewed forward migration stops deferral from using attempts; see the technical debt record. If the database itself becomes unreachable mid-run, leases expire after five minutes and the next claim retries those emails as uncertain, so no lease is held indefinitely.

| Resend response | Recorded outcome | Run continues |
| --- | --- | --- |
| 2xx with a message id | `accepted` (not delivery) | Yes |
| 409 `invalid_idempotent_request` | `idempotency_mismatch`, never retried | Yes |
| 409 `concurrent_idempotent_requests` | `concurrent_request`, retried after a minute inside the window | Yes |
| 429 (rate or quota limit) | `rate_limited`, certainly not sent | No |
| 401, 403, 404, 405 (key, domain, quota or endpoint) | `rate_limited`, certainly not sent | No |
| Other 4xx | `rejected`, never retried | Yes |
| 5xx, another 409, 2xx without an id, timeout (10 s) or network failure | `uncertain`, retried only inside the idempotency window | No |

Duplicate prevention. The idempotency key is the delivery id, which never changes. Every retry renders byte-identical content, because the template output depends only on the payload, the application URL and the derived unsubscribe link. The database records the first request's SHA-256 and refuses any different retry, and Resend refuses a different body under the same key. Uncertain sends are retried only until 23 hours after the first attempt, inside Resend's 24-hour key retention, and then close as `unconfirmed`. Acceptance is never recorded as delivery. The delivery webhook that records `delivered` and `bounced` is not built yet.

Dry run. Unless `EMAIL_SENDER_MODE=live`, the function checks only the token's shape and renders two fictional emails through the full pipeline into the dry-run provider, which has no network access. It never calls the database, so it cannot claim, prepare or complete a genuine delivery, consume an attempt or a run token, or affect any account, including retained account R. It reads no Supabase or Resend secret. Live mode fails closed unless `EMAIL_PROVIDER=resend` and every live setting is valid; there is no default provider.

Unsubscribe. Each token is the unpadded base64url HMAC-SHA-256 of the delivery id under `EMAIL_UNSUBSCRIBE_SECRET`, at least 32 random bytes, giving a stable 43-character token. Only its SHA-256 is stored, by `prepare_report_email`. The email links to `/unsubscribe?token=…`, a page that changes nothing when opened and offers an Unsubscribe button that submits a POST. The `List-Unsubscribe` header names `/unsubscribe/one-click?token=…`, which accepts only RFC 8058 POSTs and answers GET with 405. Both call `unsubscribe_report_emails` with the publishable key and no session, never say whether a token matched, and send no-store, `Referrer-Policy: no-referrer` and noindex headers; the page also sets a no-referrer meta tag and loads nothing from another origin, so neither its requests nor the redirect from its Settings link to sign-in carry the token. The token is never logged or stored by the sender or the application. Because the database ties a token to its owner, unsubscribing turns off that owner's emails and cancels everything still queued; consent, active account and recipient are rechecked before every send.

Logs. The function logs one JSON line per run with counts, the provider name, a fixed halt label and the elapsed time, plus fixed labels for refused tokens, invalid settings (the setting's name only) and database failures (a SQLSTATE or HTTP status). It never logs addresses, tokens, keys, delivery or owner ids, request bodies or provider messages.

Configuration. `EMAIL_SENDER_MODE`, `EMAIL_PROVIDER`, `RESEND_API_KEY`, `EMAIL_FROM`, `APP_URL`, `EMAIL_UNSUBSCRIBE_SECRET` and `EMAIL_BATCH_SIZE` are Edge Function secrets; the platform provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. The service role key exists only in the function and reaches only the Data API; the Resend key reaches only Resend. Neither is sent through `pg_net` or used by the application, which keeps only its publishable key.

#### Proposed scheduling

`proposals/report_email_dispatch.sql` would become a new migration after approval. It enables `pg_net` and `pg_cron`, adds a one-row private `email_dispatch_settings` table holding the function URL so the project reference stays out of the repository, and adds `unitools_private.dispatch_report_emails`, callable only by the database owner. Activation and rollback are separate owner steps listed at the end of the file.

- Interval. A cron job runs the dispatcher every 15 minutes (`*/15 * * * *`). Each pass runs the scheduler (finalize and queue due reports, close expired deliveries), purges records past retention and, only when work is due, issues one run token and posts it to the function through `pg_net` with a 150-second timeout.
- Authorization. The run token is the only credential that travels. It is valid once for five minutes and stored only as a hash. `pg_net` keeps the request body, including the token, in its queue only until the request is sent.
- Timezones. Targets are computed per owner in the database: the first 08:00 local time after the period boundary, in the timezone of the period starting there, with a 24-hour window. Every offset in use is a multiple of 15 minutes, so a pass runs within 15 minutes of each target, and daylight-saving changes and timezone moves are covered by the existing scheduling tests.
- Failure recovery. A failed pass, dispatch or function call leaves due emails queued for the next pass. A crashed sender's lease expires after five minutes and the email is retried as uncertain under the same key. Certain failures retry with backoff until the deadline, and uncertain ones only inside the idempotency window. Five attempts at most.
- Secrets. Set with `supabase secrets set` from the owner's own terminal, never in the repository, `pg_net`, cron commands or logs. Rotate the unsubscribe secret and template outside Monday delivery windows. Rotate the Resend key at any time; a run with a revoked key records `rate_limited` and stops.
- Safe activation. Deploy in dry run, invoke it once by hand with a run token, enable live mode only after the sending domain is verified, then schedule the job. Students cannot opt in until the application's `WEEKLY_EMAIL_DELIVERY=enabled`, so no email can be queued before that switch.
- Rollback. `cron.unschedule('report-email-dispatch')` stops new passes. Setting `EMAIL_SENDER_MODE=dry-run` stops sending immediately without losing queue state, and clearing `WEEKLY_EMAIL_DELIVERY` closes enrollment. Queued emails then close as expired at their deadline.

No other database change is required for live sending. Two optional forward migrations are worth considering: a `service_role` function that consumes a run token and reports due counts without claiming, so a dry run could verify authorization end to end, and raising the unsubscribe token minimum to 43 characters.

#### Verification

On December 17, 2026:

- Unit tests cover the request contract, configuration, Resend outcome mapping including both 409 categories, timeouts, the dry-run provider's lack of network access, HMAC derivation against Node's implementation, byte-identical retries, the pre-send gate, rejection without provider contact, halting and deferral, pacing, the time budget, lost leases and log content. The fictional provider keeps idempotency keys as Resend does, so tests count actual sends.
- `tests/run-sender.mjs` ran the TypeScript sender unchanged against the real delivery functions on a fresh disposable `public.ecr.aws/supabase/postgres:17.12.0.006` container with no published ports, at controlled instants. It checks:
  - two concurrent senders claiming disjoint emails, each accepted once with the hash of the exact bytes sent;
  - used, expired and unknown tokens refused;
  - the sender's unsubscribe link turning off only its owner;
  - uncertain, rate-limited and expired-lease attempts converging on one accepted email with identical requests;
  - an uncertain email closing as `unconfirmed` instead of a late resend;
  - consent withdrawal and address changes before and after the claim, all without a send;
  - a changed request refused before the provider;
  - refused tokens leaving every delivery and unsubscribe record unchanged;
  - a rate limit releasing the run's unsent emails at once for retry, not uncertain and without recorded requests, each then sent once.
- `tests/run-sender-runtime.mjs` ran the function in `public.ecr.aws/supabase/edge-runtime:v1.81.0` (Deno 2.1.4), the image pinned by the project's Supabase CLI. The function ran in a user worker limited to 2 s CPU and 256 MB, with PostgREST `v16.7` and the proposed dispatcher applied to the same disposable database. All containers shared a Docker network created with `--internal`, which has no internet route, so Resend was unreachable. It checks:
  - the module graph loads;
  - a dry run changes no delivery or token;
  - malformed and foreign-field requests are refused;
  - one dispatcher pass issued a token that `pg_net` delivered, and the function claimed, prepared and completed two emails through the Data API (the unreachable provider made the first uncertain and deferred the second);
  - a replayed token returns 401;
  - container logs hold no address, token, key or id.
- The existing database suites passed on the same container.

#### Proposed M4-03E2 deployment procedure

Each hosted step needs owner authorization. Real sending also needs a privacy notice, a verified sending domain, the merged SEC-01 Next.js security upgrade and the fix for deferred-email attempt counting, which blocks live activation.

1. Confirm a clean, reviewed commit; in the owner's terminal set `$devRef`; run `pnpm exec supabase migration list "--remote=$devRef"`.
2. Deploy `send-report-emails` with no secrets, so it runs in dry run. Confirm that the CLI bundles the shared modules under `src/lib`; if it does not, bundle them into the function directory in a reviewed build step. Confirm `verify_jwt` is off and the platform's wall-clock and CPU limits.
3. Invoke it once with a hand-issued token and confirm the dry-run response and logs. Confirm with a read-only check that no delivery or account changed, including account R.
4. Review and apply the dispatcher as a migration with `db push`, then verify grants and that `pg_net` and `pg_cron` are installed. Insert the function URL. Do not schedule yet.
5. Verify the sending domain in Resend, create a sending-only key and set the live secrets from the owner's terminal: `RESEND_API_KEY`, `EMAIL_FROM`, `APP_URL` and a fresh `EMAIL_UNSUBSCRIBE_SECRET`.
6. Build the Resend delivery webhook that calls `record_report_email_event` with a verified signature, reviewed separately.
7. With approval, opt in one owner-controlled fictional account on the deployed application with `WEEKLY_EMAIL_DELIVERY=enabled`, set `EMAIL_SENDER_MODE=live`, run one dispatcher pass by hand in the delivery window, and confirm one accepted email, the unsubscribe link and the status in Reports.
8. Schedule `report-email-dispatch` every 15 minutes and monitor the first Monday window. Roll back as described above.

### M7A-02 planner series database

`migrations/20261227100000_planner_series.sql` adds weekly repeating events to `public.planner_events`. It was [applied to production](#m7a-02-production-migration) on December 28, 2026, but not to `unitools-kit-dev`. Each occurrence is an ordinary event with its own row, so every existing read, edit and removal keeps working. Existing rows keep every value and get empty series fields.

| Column | Meaning |
| --- | --- |
| `series_id`, `series_index` | The series and the event's original place in it, 1 to 26. Set once, on insert. |
| `series_starts_at`, `series_ends_at` | The regular slot: when this occurrence happens unless it was moved alone. |
| `is_time_exception` | Computed by the database: the event's time differs from its regular slot. |

Three functions write several events at once: `create_planner_series` (2 to 26 events), `update_planner_series` and `remove_planner_series` (1 to 26 events, each with its expected revision). They run with the caller's own permissions, so row-level security and column grants apply inside them. Each one validates its whole payload, locks the caller's active profile before any event, and then writes every row or none, also when a trigger silently skips a row.

| SQLSTATE | HTTP | Meaning |
| --- | --- | --- |
| `22023` | 400 | Malformed payload, wrong number of events, or the same event twice |
| `23505` | 409 | This series was already saved: a repeated submission |
| `PT409` | 409 | At least one event changed, was removed or is not the caller's; nothing was written |
| `P0001` | 400 | Not every event of a new series was saved, so none was |
| `23503`, `23514`, `22008`, `22P02` | 409 or 400 | An unavailable subject, a value a constraint refuses, or an impossible date, id or number |
| `42501` | 403 | No active profile, or no permission |

#### What the database guarantees and what it does not

Signed-in students can write their own events directly through the Data API, including the regular slot, and can insert series fields. The guarantees below hold for those writes too. Everything in the second table is a scheduling rule that the application must apply; a student who bypasses the application can break it, but only in their own planner.

| Guaranteed for every write | By |
| --- | --- |
| A student reads and writes only their own events. The same `series_id` in two accounts is two separate series. | Row-level security, owner in every key and function |
| At most 26 places per series, each used once | Check constraint and partial unique index |
| Series fields are all set or all empty | Check constraint |
| A regular slot is finite, ends after it starts and lasts at most 168 hours | Check constraint |
| The series, place and owner of an event never change after insert, and nobody can write its revision or timestamps | Column grants and trigger |
| `is_time_exception` always matches the stored times | Generated column |
| Any change of a time, slot or text advances the revision | Trigger |
| A subject belongs to the same student; removing it clears it and keeps the events | Foreign key |

| Only through the three functions | A direct table write can instead |
| --- | --- |
| All events of a call are written, or none | Change or remove some events of a series |
| Expected revisions are compared | Overwrite the student's own newer change |
| A new series has at least 2 events, and its first submission wins | Insert a single event with series fields, or join an own series in an empty place |

| Left to the application | Even the functions accept |
| --- | --- |
| Events are a week apart, on the same local weekday and time, also across daylight-saving changes | Any valid times, in any order |
| Which events "this and later ones" covers, and which moved events keep their time | Any own events of the series |
| Regular slots that follow the series' pattern | Any valid slot |
| Overlap warnings before saving | Overlapping events |
| Recognizing a repeat after every event of the series was removed | Saving the series again, an accepted limit in the [technical debt](../docs/TECHNICAL_DEBT.md) |

The application must therefore compute times on the server, never trust slots or places from the browser, and treat stored slots as the student's own data, not as proof of a pattern.

#### Tests

`tests/planner-series` holds the suites. They need Docker, use only fictional data, and start and remove their own databases. Databases have no network, except that the API and Supabase CLI suites publish one port on `127.0.0.1`. Nothing hosted is contacted. They use the images that the other database and backup tests already use.

```powershell
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON supabase/tests/planner-series/run.mjs
```

It takes two to three minutes. Name suites to run only those:

| Suite | Covers |
| --- | --- |
| `rules` | Limits, malformed payloads, all-or-nothing writes, silently skipped rows, exceptions, exact privileges, isolation, duplicates, and both sides of the boundary above |
| `concurrency` | Competing edits, removals, submissions, subject removal, deactivation and account deletion in real concurrent sessions, with lock order and killed sessions |
| `migration` | A failure after every statement, a lock timeout, existing rows, rollback, and `supabase db push` with a failing and a working migration |
| `catalog` | The backup catalog's definitions after a dump and restore, for different readers, and after seven kinds of change |
| `api` | A real PostgREST with the planner code of the production release and of M7A-01, before and after the migration, after a rollback and after applying it again, plus direct calls |
| `app` | The planner code of this working tree on a real PostgREST: weekly events, later ones, conflicts, overlap warnings, isolation, repeated and simultaneous submissions, and the number of requests |
| `broken` | Fifteen versions of the migration with one rule broken each. The suites must notice every one |

The `api` suite reads both releases from Git history, so it needs a full clone.

#### Applying and rolling back

`database.types.ts` was generated from a disposable local database, because no hosted project had the migration then. The generator reproduced the committed types from the four earlier migrations first, apart from the block naming the hosted PostgREST version, which is kept. **This application needs the migration**: without it the planner and today's schedule cannot be read. Production has it, and `unitools-kit-dev` does not.

The generated column rewrites `planner_events` under a short exclusive lock. `tests/planner-series/rollback.sql` undoes the migration and keeps every event, but not which events belonged together. Nothing applies that file; an approved rollback would become a new forward migration.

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

### M6-02 production database migration

The owner created `anyweek-prod` on Supabase Free for production (M6-01). On December 20, 2026, the owner authorized applying exactly the four approved migrations to it from `main` at `b21a4b9fc85fcc2b105da6cd97dd57d1bbd311a3`.

The read-only preflight confirmed a clean tree matching `origin/main`, a single healthy `anyweek-prod` project in Singapore (`ap-southeast-1`), separate from `unitools-kit-dev`, and PostgreSQL 17.12. The Auth columns, functions, roles and privileges that the migrations need were present. The database had no application schema, migration history, Auth users, identities, sessions or stored files, and no backups. The dry run listed only these files, in this order:

| Migration | SHA-256 of the committed text |
| --- | --- |
| `20261215100000_database_foundation.sql` | `75c422db434ced3d65a9a18a01ecc114b149ba571ecfb64a50fac552208181d4` |
| `20261216100000_planner_events.sql` | `5406ed01c9cbcbbb90ba3efd4129ca1791c750930340986b1dfcda198ae90998` |
| `20261216200000_weekly_reports.sql` | `fd2ab889b9c5e2b506513ce617d252c152a261c58d8f1c6ba2bdc4f595b4d60a` |
| `20261217100000_email_deliveries.sql` | `738c68cc8ebf3f7b9395ccdd24c79b1eecc78d978ad945e5bcb82977d626bf5b` |

The files were exported from the reviewed commit and matched these checksums byte for byte, because the Windows checkout had CRLF line endings. Immediately before the apply, a script rechecked the checksums, the target's name, region and status, and the dry run. All four migrations were then applied with `supabase db push`, naming the production target explicitly and skipping vault secrets.

Read-only checks afterward confirmed:

- Schema: history lists exactly the four migrations. All 48 functions in the `public` and private schemas match the files and have an empty search path, with no missing or extra function. There are seven public and three private tables, and every constraint is validated.
- Row-level security: enabled on all seven public tables, with the six expected policies, all for `authenticated` only. `task_history` has no policy and no client access.
- Permissions: `anon` has no table access and may call only the unsubscribe function. `authenticated` has only the approved table and column privileges and seven functions. `service_role` may call only the four sender functions and the unsubscribe function, and cannot read or write rows in any of these tables. It keeps the platform's default truncate, references, trigger and maintain privileges on every public table except `email_deliveries`. No client role can use the private schema.
- Triggers: all 14 are present and enabled, including the one that creates a profile for each new Auth user.
- Data: no Auth users, identities or sessions, and every application table is empty.
- Email: `pg_cron` and `pg_net` are not installed, so nothing is scheduled or sent.

These checks read the catalog. Isolation between two signed-in accounts has not been tested on production, and production was not compared with the development database. `unitools-kit-dev`, retained account R, the CLI's development link and the local environment file were not touched.

`migration list` and `db push`, including its dry run, create a short-lived login role named `cli_login_postgres` on the target. It is not a superuser, but it is a member of `postgres`, and its login expires after about five minutes. Expect it in the catalog after any such command. The M7A-02 apply below used the database password instead, which creates no such role.

### M7A-02 production migration

On December 28, 2026, the owner approved the read-only preparation and then, separately, applying exactly `20261227100000_planner_series.sql` to `anyweek-prod` from `main` at `98a1360c700815bf98ba80beedbea0c839cd297e`. The SHA-256 of its committed text is `f63e19ba0c35902d50593971d55c51833cf8860d1ffe9b88751881ce2db5ef7e`.

Before the apply, a new encrypted backup passed its 16 coverage checks and every check of the isolated restore test, and a copy downloaded from Google Drive matched it. The apply was rehearsed on disposable local databases, including wrong results, a held lock and the rollback. Production then matched the rehearsed starting point in all 19 read-only checks, and the dry run listed only this migration.

The CLI sets no lock limit: behind an open transaction, `supabase db push` would wait without end, and planner requests would queue behind it. Production's connection ignored a limit set through `PGOPTIONS`. The applied copy therefore had one extra first line, inside the migration's own transaction, so a blocked apply would stop and write nothing:

```sql
set local lock_timeout = '5s';
```

Production's migration history stores that line, so its record has one statement more than the file. The file in this repository is unchanged. Use the same limit for any later migration that locks a table in use.

The migration was applied once, and the CLI finished in 1.3 seconds. All 30 read-only checks passed afterward:

- Schema: history lists the four earlier migrations and this one. The new columns, constraints, index and functions match the rehearsal, and nothing else changed.
- Permissions: row-level security is on for every public table, `anon` still has no table access, and only `authenticated` may call the three series functions.
- Data: the existing event kept every value and has empty series fields. Every row in the other application tables, `auth.users` and `auth.identities` was unchanged.
- No login role was created or renewed, and no extension that schedules or sends was installed.

The deployed application, still `36c733f`, then passed all 21 signed-out checks. The owner signed in to it with a new fictional test account and passed all seven steps: the dashboard and planner opened, an event was added, changed and removed, the changes survived reloads, and sign-out worked. The operator's own account was not used.

Later that day the owner merged the application as [PR #28](https://github.com/Samm24TT/unitools-kit/pull/28) and ran a read-only query of the migration history. It returned 10 statements, the lock limit as the first line, and the rest identical to the file here. The owner then deployed `4d2cf9b9ac65659c1c7c3a6b96e644efb7523856`, and weekly events passed on production, as the [deployment plan](../docs/DEPLOYMENT.md#2-vercel-project) records.
