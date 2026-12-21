# Backup and recovery

`anyweek-prod` runs on Supabase Free, which keeps no backups and offers no point-in-time recovery. The owner decided on December 21, 2026 how AnyWeek backs itself up. The scripts in [`ops/backup`](../ops/backup) do the work and were tested end to end on fictional data. The first production export and restore test still need the owner's separate approval.

## Policy

| Rule | Decision |
| --- | --- |
| When | Every week, and before every production migration |
| Kept | 28 days, then deleted from every copy |
| Where | The owner's laptop, with BitLocker on, and one offline USB drive. Never in the repository, CI, OneDrive or other cloud storage |
| Protection | AES-256 (GnuPG), with a passphrase of at least 16 characters kept in the owner's password manager |
| Deleted accounts | Stay in backups until they expire. After any restore, deletions requested since the backup are made again |
| Pausing | Free projects pause after about a week without activity. Sign in weekly, and reactivate from the Dashboard if it pauses |

The privacy notice states the 28-day retention.

## Making a backup

Run in Windows PowerShell from the repository, with Docker Desktop running:

```powershell
powershell -ExecutionPolicy Bypass -File ops\backup\anyweek-backup.ps1
```

The script:

1. Checks the tools, that the backup folder is outside the repository and OneDrive, and that BitLocker protects the drive. It stops otherwise.
2. Accepts only the anyweek-prod project reference, checked against a stored hash, rejects the development project, and asks for `anyweek-prod` to be typed.
3. Asks privately for the database password and the passphrase. They reach only the export process, through its environment, and GnuPG, through its standard input, and are cleared even if the script fails. The CLI uses `SUPABASE_DB_PASSWORD` for the project linked in its working folder, so the script links production only in its own temporary folder; the repository stays linked to development. Without a password, the CLI would instead create or reactivate a temporary login role in the database. So before connecting, a dry run must confirm that the CLI will use the password; every export stops if the CLI reports a temporary login role; and the script compares `cli_login_*` roles before and after, including their expiry, login flag, memberships and identity, and stops on any difference. Such roles are also left out of the backup.
4. Exports with the project's Supabase CLI, following Supabase's [Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore) guide: roles, schema, data, and the migration history. It also exports the `auth` schema, because AnyWeek adds a trigger to `auth.users`, which the guide says must be restored separately.
5. Reads the catalog before and after, read-only, and stops if anything changed in between. It then checks that the export holds every table, row-level security setting, policy, trigger, function and grant with its privilege, and exactly the rows of every application, private and Auth table, including the migration history.
6. Saves `acl.sql`. A new Supabase project grants `anon`, `authenticated` and `service_role` privileges on new tables and functions by default, and a dump never revokes them. Restored without it, anyone could call the email sender's functions. `acl.sql` removes those defaults in the application schemas and reapplies exactly the dumped privileges.
7. Bundles the files with a manifest, encrypts the bundle, proves that it decrypts to the identical bundle and refuses a wrong passphrase, and only then deletes every plaintext file. On any failure it deletes the plaintext and keeps nothing.

The result is a unique folder, readable only by the owner, with the `.gpg` file and its `.sha256` checksum. Copy both to the USB drive.

## Testing a restore

```powershell
powershell -ExecutionPolicy Bypass -File ops\backup\anyweek-restore-test.ps1 -Archive <path to the .gpg file>
```

The test builds a stand-in for a new Supabase project from official components: the Supabase Postgres image, whose Auth schema the official Auth service image (`gotrue`, the version matching production's Auth migrations) brings up to date with its `migrate` command before exiting. Both run on an internal Docker network with no published ports and no route to the internet. No Auth server stays up and no mail service exists, so nothing can send a request or an email.

It restores in the guide's order: roles, schema, `acl.sql`, the custom auth triggers, replica mode and data in one transaction, then the migration history. It purges sign-in state as below, and compares the result with the catalog recorded at backup time: row counts and content of every table, including `auth.users`, `auth.identities` and their link, triggers, policies, row-level security, functions, grants, and the effective privileges of `anon`, `authenticated` and `service_role`, including those inherited from `PUBLIC`. It also checks that only `service_role` can call the four email sender functions, that `anon` can call `unsubscribe_report_emails`, and that nothing private is reachable by `anon` or `authenticated`. The containers, network and decrypted files are always removed.

On fictional data it passed every check. A control run without `acl.sql` failed exactly where expected: `anon` could call the email sender functions and reach seven public tables.

`ops/backup/test-fixture.sh` builds the fictional source database used for those tests.

## Recovering production

1. Create a new Supabase project, or use the existing one if only data was lost. Note that Supabase Free allows two active projects.
2. Restore in the order above with `psql`, against the new project's connection string, as in Supabase's guide.
3. Run [`ops/backup/post-restore.sql`](../ops/backup/post-restore.sql) as `postgres`. A restore brings back sessions, refresh tokens and pending invitation and reset tokens, and a refresh token is checked against the database, so a restored one could sign someone in again. The script deletes them all. Everyone signs in again, and pending invitations or resets are requested again.
4. Delete again every account whose deletion was requested after the backup was taken. The requests are in the AnyWeek inbox. Confirm with read-only counts.
5. Reapply the settings that a dump does not hold: the [authentication setup](AUTH_SETUP.md), SMTP, templates and URLs, then point Vercel's Supabase variables at the project if it changed and redeploy.

## Monthly mailbox cleanup

Gmail keeps every invitation and password reset email that Supabase sends through it in the AnyWeek mailbox's Sent folder, with the student's address and a one-time link that expires after an hour. Each month, delete those emails, and resolved requests in the inbox, once they are more than 30 days old. The privacy notice states this.
