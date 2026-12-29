# Backup and recovery

`anyweek-prod` runs on Supabase Free, which keeps no backups and offers no point-in-time recovery. The owner decided on December 21, 2026 how AnyWeek backs itself up. On December 24, 2026 the owner replaced the offline USB drive with Google Drive for the second copy. The scripts in [`ops/backup`](../ops/backup) do the work. They were tested end to end on fictional data, and on December 24, 2026 a production backup passed all 16 of its checks and all 54 checks of the isolated restore test. A second one passed both on December 28, before the M7A-02 migration. No backup has been made since that migration, so the next one is the first with the weekly event tables and needs its own restore test.

## Policy

| Rule | Decision |
| --- | --- |
| When | Every week, and before every production migration |
| Kept | 28 days from the day the backup was made, then permanently deleted from the laptop and from Google Drive, including its Trash |
| Original | The owner's laptop, with BitLocker on |
| Second copy | Google Drive, uploaded by hand by the owner. Only the encrypted `.gpg` file and its `.sha256` checksum. Never in the repository, CI, OneDrive or any other cloud storage |
| Protection | AES-256 (GnuPG), with a passphrase of at least 16 characters kept in the owner's password manager. Never in Google Drive or in the Google account that holds the backups |
| Deleted accounts | Stay in backups until they expire. After any restore, deletions requested since the backup are made again |
| Pausing | Free projects pause after about a week without activity. Sign in weekly, and reactivate from the Dashboard if it pauses |

The privacy notice states the 28-day retention, the Google Drive copy, and that Google can take longer to clear deleted files from its own systems.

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

The result is a unique folder, readable only by the owner, with the `.gpg` file and its `.sha256` checksum. Then make the second copy. Run the restore test below first if the database structure or the backup scripts changed since the last tested backup, and before every production migration. Other weekly backups rely on the script's own checks, which prove that the file is complete and can be decrypted.

## Copying a backup to Google Drive

Only the owner uploads, by hand, in the browser. No script or agent does it. Encryption protects the copy only while the passphrase stays out of Google, so anyone who gets into the Google account finds files they cannot open.

Before the first upload, check that:
- the Google account belongs to the owner alone and has 2-Step Verification on;
- the passphrase is in a password manager that is not part of that Google account and can be opened without the laptop, because this copy is for when the laptop is lost;
- Google Drive for desktop, if it is ever installed, does not sync or back up `C:\AnyWeekBackups` or the temporary folder. The backup script briefly holds unencrypted files there, and a sync could upload them.

For each backup:

1. Upload it only after the backup script, and the restore test if one is due, passed.
2. In a private Drive folder that is not shared with anyone or by link, upload exactly two files: the `.tar.gz.gpg` and its `.tar.gz.gpg.sha256`. Never upload anything else, such as an extracted file, a script log, a screenshot or the passphrase.
3. Download both files again into a new, empty folder on the BitLocker-protected drive and compare the download with the original. The command must print `True`:

   ```powershell
   (Get-FileHash "<downloaded .gpg file>").Hash -eq (Get-FileHash "<original .gpg file>").Hash
   ```

4. Delete the downloaded files permanently (Shift+Delete), also from Downloads if they were there first. An ordinary delete keeps them in the Recycle Bin, where nothing removes them after 28 days. The copy counts as verified only after step 3 printed `True`.

Keep earlier backups until the new one's Google Drive copy is verified and its restore test, if one is due, passed.

## Deleting expired backups

At each weekly backup, delete every backup that is 28 days old or will be before the next weekly backup, going by the date in its name. Waiting until a backup is already past 28 days would keep it up to a week too long:

1. On the laptop, delete its folder permanently (Shift+Delete), so that it does not stay in the Recycle Bin.
2. In Google Drive, delete both files, then open Trash and choose **Delete forever** for them. Otherwise [Drive keeps them in Trash for another 30 days](https://support.google.com/drive/answer/2375102), past the 28-day limit.
3. Check that neither the laptop, its Recycle Bin, the Drive folder nor Drive's Trash still holds them.

After a permanent deletion nobody can restore the file from Drive, but Google's systems clear it later: [generally within about two months, and within up to six months from its backups](https://policies.google.com/technologies/retention). It stays encrypted there. The privacy notice says so.

If no newer verified backup exists, make one first. Do not keep an expired one instead.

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
- the full definition of every constraint, index and generated column in the application schemas, including partial index predicates, foreign key actions and whether a constraint was validated. A backup made before December 27, 2026 did not record them: the test then prints `NOT CHECKED` for each and compares everything else;
- table grants with their privilege and grant option, function grants by signature, and column grants column by column. A function whose access list is left implicit and one that states the same privileges compare as equal; any added, missing or widened privilege, including PUBLIC's, does not;
- the effective privileges of `anon`, `authenticated` and `service_role`, including those inherited from `PUBLIC`.

It also checks that only `service_role` can call the four email sender functions, that `anon` can call `unsubscribe_report_emails`, and that nothing private is reachable by `anon` or `authenticated`.

Every container and network the test creates carries a label unique to that run, and its temporary folder must not exist beforehand. Cleanup, which also runs on failure or Ctrl+C, removes only those, with the containers' volumes and the decrypted files. It then checks that none is left. The test passes only if every check passed and that cleanup was verified.

It passed every check on fictional data and, on December 24, 2026, on a production backup. Negative tests on fictional data failed safely, each leaving no resource of its own behind:
- name collisions with an existing folder, network or container, which were left untouched;
- failures after partial creation;
- a network that was not internal, a missing probe tool, a failed, incomplete or broken probe, and a failed control connection, all stopped before the restore;
- a temporary folder or Docker data disk on an unprotected drive, with archives under any name, refused before decrypting;
- a backup whose `acl.sql` granted a different column with the same privilege, which failed on the exact column comparison;
- a restored database with an index predicate removed, a limit raised and a generated column's rule changed, which failed on exactly those three comparisons. The previous script passed the same database.

The definitions are compared in PostgreSQL's simplified format, because a restore drops redundant parentheses from some existing checks. Names that depend on the reader's search path are written out or left out, since the backup and the restore test read the catalog as different roles.

A control run without `acl.sql` failed exactly where expected: `anon` could call the email sender functions and reach seven public tables.

`ops/backup/test-fixture.sh` builds the fictional source database used for those tests. It applies the hosted default privileges before the migrations, so its table, column and function grants and its effective privileges match production's entry by entry. Like production, it has Storage and Realtime tables that are empty apart from their migration records. It includes a weekly series with one moved and one removed event.

The restore runs as `postgres`, which must be able to switch to the owner of every restored object. The role export carries no role memberships, so a restore of objects owned by another custom role stops with an error. Production has no such objects. It labels its own resources, and both its cleanup after a failed setup and its `down` command remove only those and verify the removal.

## Recovering production

1. Use the original on the laptop. If the laptop is lost, download both files from Google Drive to a computer whose drive is encrypted, and check the file against its checksum. Create a new Supabase project, or use the existing one if only data was lost. Note that Supabase Free allows two active projects.
2. Restore in the order above with `psql`, against the new project's connection string, as in Supabase's guide.
3. Run [`ops/backup/post-restore.sql`](../ops/backup/post-restore.sql) as `postgres`. A restore brings back sessions, refresh tokens and pending invitation and reset tokens, and a refresh token is checked against the database, so a restored one could sign someone in again. The script deletes them all. Everyone signs in again, and pending invitations or resets are requested again.
4. Delete again every account whose deletion was requested after the backup was taken. The requests are in the AnyWeek inbox. Confirm with read-only counts.
5. Reapply the settings that a dump does not hold: the [authentication setup](AUTH_SETUP.md), SMTP, templates and URLs, then point Vercel's Supabase variables at the project if it changed and redeploy.

## Emails of deleted accounts

Gmail keeps every invitation and password reset email that Supabase sends through it, with the student's address and a one-time link that expires after an hour. The privacy notice promises that these, and emails with a student, are deleted within 30 days after the account. Do it once the last backup that still holds the account is gone, which takes up to 28 days: until then the deletion request is the reminder to delete the account again after a restore.
