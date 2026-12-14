# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

[Supabase](https://supabase.com) is an open source Postgres development platform.

## M2-04B database foundation

The local test runner requires `psql` and a disposable PostgreSQL database with Supabase Auth schemas, roles, and the foundation migration applied. It connects to TCP loopback only, using port 54322 by default or `UNITOOLS_TEST_DB_PORT`. Use private local client configuration for authentication. Run `pnpm exec node supabase/tests/run-foundation.mjs`. The first suite rolls back its fixtures. The concurrency suite uses separate sessions with committed fictional fixtures and deletes those fixtures afterward. Never forward a hosted database through this test port.

### M2-04C hosted review and apply

1. In the Dashboard, confirm `unitools-kit-dev`, its exact project reference, PostgreSQL version (`SHOW server_version_num`), and recovery options under **Database → Backups**. The owner reported PostgreSQL 17.12. Compare the reference privately against the application Project URL and the CLI project listing.
2. In an existing authorized owner session, set `$devRef` explicitly. Run `pnpm exec supabase migration list "--remote=$devRef"` and `pnpm exec supabase db push "--remote=$devRef" --dry-run`. Resolve unexplained history or schema drift before proceeding. Rehearse the actual SQL and a forced migration failure on an isolated local database.
3. On Free, arrange an authorized logical backup if existing data needs protection. Verify its scope, including Auth dependencies, keep it outside Git, and rehearse restore on an isolated target. After a failed transactional migration, inspect schema and history before retrying. For a committed defect, review a forward repair. Never reset hosted data or repair migration history as a shortcut.
4. After separate apply approval, run `pnpm exec supabase db push "--remote=$devRef"`. Recheck history and verify ownership isolation using two fictional accounts with ordinary sessions. Run the destructive test fixtures only on a disposable local database. Generate types from the verified development target with `pnpm exec supabase gen types typescript --schema public "--remote=$devRef"`. Review before saving. Production migrations require separate authorization.
