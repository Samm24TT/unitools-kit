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

1. Checks that Docker is the local Windows Docker Desktop engine, because the CLI's export containers run there and production data streams through them. `DOCKER_HOST` must not be set; the active context, whether chosen by `DOCKER_CONTEXT` or `docker context use`, must point to Docker Desktop's local named pipe; and the engine there must report Docker Desktop with Linux containers. That endpoint is then pinned for every Docker and CLI call of the run. Remote TCP, SSH or named-pipe contexts are refused before anything is created.
2. Checks the tools, that the backup folder is outside the repository and OneDrive, and that BitLocker protects the drive of the backup folder and of the temporary folder, in every mode, test mode included. It stops otherwise.
3. Accepts only the anyweek-prod project reference, checked against a stored hash, rejects the development project, and asks for `anyweek-prod` to be typed.
4. Asks privately for the database password and the passphrase. They reach only the export process, through its environment, and GnuPG, through its standard input, and are cleared even if the script fails. Error messages are masked: passwords, also URL-encoded, connection strings, access tokens, JWTs, emails and the project reference. The one call that runs in debug mode never prints its output, not even on failure.
5. Keeps the CLI on the password. Without a password, or for a project other than the one linked in its working folder, the Supabase CLI creates or renews a temporary `cli_login_*` role in the database instead. The script prevents that the only way it can: it gives the CLI the password and links production in the script's own temporary folder, the setup in which the CLI uses the password. The repository stays linked to development. It then watches for the fallback in three ways. Each can only see it once the CLI has chosen it, so none of them guarantees that no role was created:
   - The CLI is stopped the moment it announces a temporary login role. In tests with a fictitious project, that was always before its first request to Supabase.
   - Before anything is exported, a dry run in debug mode must announce that the CLI uses the password.
   - A read-only snapshot of the `cli_login_*` roles, taken before the first call, is compared after every CLI call that can reach the database, and once more after the export. It covers each role's identity, expiry, login flag, connection limit and memberships. A password change alone does not show in it; only the CLI's own messages reveal that.

   The catalog queries use the CLI's read-only query through the Supabase Management API, which needs no database login, and are watched the same way. If any of these checks fires, the backup stops with a message to report it and not to retry. A role may by then exist or have been renewed on production, so disabling it is a production change for the owner to approve. Such roles are never included in the backup.
6. Exports with the project's Supabase CLI, following Supabase's [Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore) guide: roles, schema, data, and the migration history. It also exports the `auth` schema, because AnyWeek adds a trigger to `auth.users`, which the guide says must be restored separately. The data export holds AnyWeek's data only: the `public`, `unitools_private` and `auth` schemas. Supabase's own Storage, Realtime and Vault tables are recreated by a new project's services and are not exported. The backup stops instead if any table outside AnyWeek's schemas holds rows other than its service's own migration records, or cannot be read, and again if those tables change during the export. If AnyWeek ever stores files or secrets there, the backup must be extended first.
7. Reads the catalog before and after, read-only, and stops if anything changed in between. On production the read-only query runs as `supabase_read_only_user`, which bypasses row-level security but is not a member of `anon`, `authenticated` or `service_role`. Grants are therefore read from the access lists in the system catalogs: `information_schema` shows only grants involving the querying role, and showed none of theirs. Test mode queries the fixture as that same role. It then checks that the export holds every table, row-level security setting, policy, trigger, function, table grant with its privilege, column grant with its exact column, and exactly the rows of every application, private and Auth table, including the migration history.
8. Saves `acl.sql`. A new database applies its own default privileges to new tables and functions, and a dump never revokes them. Restored without it on the local image, anyone could call the email sender's functions. A dump also writes nothing for an access list equal to PostgreSQL's default, such as PUBLIC's EXECUTE on a function, so that privilege would otherwise depend on the target's defaults. `acl.sql` removes every privilege of PUBLIC, `anon`, `authenticated` and `service_role` in the application schemas, reapplies exactly the dumped privileges, and then grants PUBLIC's EXECUTE explicitly on every function that had it.
9. Bundles the files with a manifest, encrypts the bundle, proves that it decrypts to the identical bundle and refuses a wrong passphrase, and only then deletes every plaintext file. On any failure it deletes the plaintext and keeps nothing. It deletes only inside the folder it created itself, refuses a folder that already exists, and checks afterwards that nothing but the encrypted file and its checksum is left. It reports success only if that check passes.

The result is a unique folder, readable only by the owner, with the `.gpg` file and its `.sha256` checksum. Copy both to the USB drive.

## Testing a restore

```powershell
powershell -ExecutionPolicy Bypass -File ops\backup\anyweek-restore-test.ps1 -Archive <path to the .gpg file>
```

Every archive is treated as production data, whatever its file name. Before decrypting anything, the test checks that BitLocker protects the drive of the temporary folder and the drive of Docker Desktop's data disk, where the restored database lives. It accepts only the local Docker Desktop engine, checked and pinned as for the backup, and it never contacts a refused engine, not even to clean up.

The test builds a stand-in for a new Supabase project from official components: the Supabase Postgres image, whose Auth schema the official Auth service image (`gotrue`, the version matching production's Auth migrations) brings up to date with its `migrate` command before exiting. Both run on an internal Docker network with no published ports. No Auth server stays up and no mail service exists.

Before any backup data is loaded, [`isolation-probe.sh`](../ops/backup/isolation-probe.sh) runs inside the database container. The test continues only if every result shows isolation:
- a control connection inside the network succeeds, which shows the probe can connect at all;
- the container has no default route;
- public addresses are unreachable;
- a public host name does not resolve.

A missing tool, a failed or incomplete probe, or any unexpected result counts as inconclusive. It stops the test before the restore, as a reachable outside does.

It restores in the guide's order: roles, schema, `acl.sql`, the custom auth triggers, replica mode and data in one transaction, then the migration history. It purges sign-in state as below, and compares the result with the catalog recorded at backup time:
- row counts and content of every table, including `auth.users`, `auth.identities` and their link;
- triggers, policies, row-level security and functions;
- table grants with their privilege and grant option, function grants by signature, and column grants column by column. A function whose access list is left implicit and one that states the same privileges compare as equal; any added, missing or widened privilege, including PUBLIC's, does not;
- the effective privileges of `anon`, `authenticated` and `service_role`, including those inherited from `PUBLIC`.

It also checks that only `service_role` can call the four email sender functions, that `anon` can call `unsubscribe_report_emails`, and that nothing private is reachable by `anon` or `authenticated`.

Every container and network the test creates carries a label unique to that run, and its temporary folder must not exist beforehand. Cleanup, which also runs on failure or Ctrl+C, removes only those, with the containers' volumes and the decrypted files. It then checks that none is left. The test passes only if every check passed and that cleanup was verified.

On fictional data it passed every check. Negative tests failed safely, each leaving no resource of its own behind:
- name collisions with an existing folder, network or container, which were left untouched;
- failures after partial creation;
- a network that was not internal, a missing probe tool, a failed, incomplete or broken probe, and a failed control connection, all stopped before the restore;
- a temporary folder or Docker data disk on an unprotected drive, with archives under any name, refused before decrypting;
- a backup whose `acl.sql` granted a different column with the same privilege, which failed on the exact column comparison.

A control run without `acl.sql` failed exactly where expected: `anon` could call the email sender functions and reach seven public tables.

`ops/backup/test-fixture.sh` builds the fictional source database used for those tests. It applies the hosted default privileges before the migrations, so its table, column and function grants and its effective privileges match production's entry by entry. Like production, it has Storage and Realtime tables that are empty apart from their migration records.

The restore runs as `postgres`, which must be able to switch to the owner of every restored object. The role export carries no role memberships, so a restore of objects owned by another custom role stops with an error. Production has no such objects. It labels its own resources, and both its cleanup after a failed setup and its `down` command remove only those and verify the removal.

## Recovering production

1. Create a new Supabase project, or use the existing one if only data was lost. Note that Supabase Free allows two active projects.
2. Restore in the order above with `psql`, against the new project's connection string, as in Supabase's guide.
3. Run [`ops/backup/post-restore.sql`](../ops/backup/post-restore.sql) as `postgres`. A restore brings back sessions, refresh tokens and pending invitation and reset tokens, and a refresh token is checked against the database, so a restored one could sign someone in again. The script deletes them all. Everyone signs in again, and pending invitations or resets are requested again.
4. Delete again every account whose deletion was requested after the backup was taken. The requests are in the AnyWeek inbox. Confirm with read-only counts.
5. Reapply the settings that a dump does not hold: the [authentication setup](AUTH_SETUP.md), SMTP, templates and URLs, then point Vercel's Supabase variables at the project if it changed and redeploy.

## Monthly mailbox cleanup

Gmail keeps every invitation and password reset email that Supabase sends through it in the AnyWeek mailbox's Sent folder, with the student's address and a one-time link that expires after an hour. Each month, delete those emails, and resolved requests in the inbox, once they are more than 30 days old. The privacy notice states this.
