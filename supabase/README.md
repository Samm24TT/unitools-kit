# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

[Supabase](https://supabase.com) is an open source Postgres development platform.

## M2-04B database foundation

The local test runner requires `psql` and a disposable PostgreSQL database with Supabase Auth schemas, roles, and the foundation migration applied. It connects to TCP loopback only, using port 54322 by default or `UNITOOLS_TEST_DB_PORT`. Use private local client configuration for authentication. Run `pnpm exec node supabase/tests/run-foundation.mjs`. The first suite rolls back its fixtures. The concurrency suite uses separate sessions with committed fictional fixtures and deletes those fixtures afterward. Never forward a hosted database through this test port.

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
