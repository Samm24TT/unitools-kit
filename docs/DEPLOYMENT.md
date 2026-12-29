# Beta deployment preparation

This is the M6 plan for the private beta at RM 0 per month. The production database is migrated, authentication is configured and the application is deployed, as sections 1 and 2 record. Section 3 lists what must still pass before the first invitation, section 4 the steps to open the beta, and section 5 the routine while it runs. Each step needs the owner's approval, and only the owner types passwords and keys.

## Planned services

The product owner chose these on December 20, 2026. A row stays unverified until its check passes. The final pull request then removes the matching detail from `unconfirmed` in [`product.ts`](../src/lib/product.ts), which also removes its mark from the public pages.

| Detail | Plan | Status | Check |
| --- | --- | --- | --- |
| `contactEmail` | `anyweek.support@gmail.com` | Verified December 29, 2026 | A message from another address arrived. It first landed in spam, so the owner added a filter that keeps mail to this address out of spam. |
| `domain` | `anyweek-app.vercel.app` | Verified December 20, 2026 | The name is assigned to the owner's Vercel project, which serves the application there. `anyweek.vercel.app` belongs to an unrelated app. Unmarked on public pages. |
| `host` | Vercel Hobby | Verified December 24, 2026 | The account exists, its settings match section 2 and the reviewed application runs there. |
| `dataRegion` | Separate Supabase Free project in Singapore (`ap-southeast-1`) | Verified December 20, 2026 | The project's settings show the region. Unmarked on public pages. |
| `emailProvider` | Gmail SMTP | Verified December 21, 2026 | The [hosted checklist](AUTH_SETUP.md#4-hosted-verification-checklist) passed for the beta, including delivery to a real INTI address. |
| `privacyDate` | The day the final notice is deployed | **Open** | The privacy review is complete, and the notice is merged and deployed on that day. |

The public pages still mark `contactEmail`, `host` and `emailProvider` as to be confirmed. The final pull request removes those marks together with the reviewed notice, so that the notice changes once.

## 1. Production database

- [x] The owner created the production project, `anyweek-prod`, in Singapore. `unitools-kit-dev`, its test data and account R are unchanged.
- [x] With approval, the four migrations were applied in order and the catalog was confirmed. See the [production record](../supabase/README.md#m6-02-production-database-migration).
- [x] With separate approval, the M7A-02 migration for weekly events was applied on December 28, 2026, after a new backup passed its restore test. See the [M7A-02 record](../supabase/README.md#m7a-02-production-migration).
- [x] Follow the [authentication setup](AUTH_SETUP.md) in its order: settings, SMTP, then templates. Check every setting in its table against the project. The owner configured all three on December 20, 2026. A read-only comparison that day matched the settings table, including both password-update settings, the Site URL and the single redirect URL.

Do not push `supabase/config.jsonc`: it holds local defaults that are weaker than the hosted settings need to be.

Free projects can pause after about a week of low activity, such as a semester break, and have no daily backups to rely on. The preflight found no backup or point-in-time recovery for `anyweek-prod`. On December 21, 2026, the owner decided on an encrypted export every week and before every migration, kept for 28 days on the owner's encrypted laptop and an offline USB drive. On December 24, 2026, the owner replaced the USB drive with Google Drive: the owner uploads only the encrypted `.gpg` file and its `.sha256` checksum, by hand, and the 28 days stay. The [backup and recovery runbook](BACKUP.md) describes the tested scripts, the upload, the deletion of expired copies and the restore. The privacy notice states the retention and the Google Drive copy, and a restore re-applies deletions requested since the backup.

## 2. Vercel project

1. Before connecting the repository, turn off model training under Team Settings, Data Preferences. Hobby allows it by default.
2. Import the repository. [`vercel.json`](../vercel.json) runs functions in Singapore and turns off automatic Git deployments, so merging to `main` does not publish anything. If the import itself starts a deployment, it has no Supabase values and nobody can sign in.
3. Check that the project uses Node.js 22, which `package.json` requests. Vercel reads the pinned pnpm from `packageManager` in `package.json`, so `ENABLE_EXPERIMENTAL_COREPACK` is not needed. Check the version in the build log.
4. Set these for **Production** only, so preview builds never reach student data:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | The production project's URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Its publishable key, never a secret or service-role key |
| `ENABLE_UI_PREVIEW` | Leave unset, or `false`. The preview opens only when it is exactly `true`. |
| `WEEKLY_EMAIL_DELIVERY` | Leave unset. Weekly emails are deferred until after the beta. |

5. With approval, deploy a reviewed `main` commit by hand from the Vercel Dashboard.

On December 20, 2026, the owner deployed the application to production at `https://anyweek-app.vercel.app`. The first invitation then failed with "Your password could not be saved" without using the link. Read-only production logs showed that no request reached Supabase Auth, and a local reproduction gave the same message only when the Supabase variables were missing or invalid, so check both variables and redeploy after changing them. The owner's later tests passed.

On December 24, 2026, the owner worked through the hosted settings and deployed again. Only the owner used the Vercel and Supabase dashboards:

- The Node.js project setting was changed from 26.x to 22.x, which matches `package.json`.
- Model training is off.
- The only production variables are the two Supabase ones, for **Production** only. No shared variables exist. `ENABLE_UI_PREVIEW` and `WEEKLY_EMAIL_DELIVERY` are unset, so the preview and weekly emails are off.
- The deployed commit was `36c733f6a9f636916b909c5841567aebad116595`, after its CI passed. It replaced `09f22015059ed678368d96cdb4b29ac7c28899aa`.
- All 21 signed-out checks passed on the live site: public pages, sign-in redirects, unavailable previews, the current draft privacy notice and enforced HTTPS. The owner's signed-in checks with the fictional test account passed too: every page, adding and removing a task and an event, weekly emails unavailable, and sign-out.

On December 28, 2026, the owner deployed M7A, today's schedule and weekly events:

- The deployed commit is `4d2cf9b9ac65659c1c7c3a6b96e644efb7523856`, after its CI passed. No variable changed.
- **Rollback:** go back to `36c733f6a9f636916b909c5841567aebad116595` in Vercel. It works with the M7A-02 migration, so leave the migration in place.
- All 21 signed-out checks passed, and the served files showed that the new build was live. They passed again on December 29.
- All 12 signed-in steps passed with a new, empty fictional account: adding a weekly class, the overlap warning and "Save anyway", moving one event, renaming and removing later ones, a reload, and sign-out. The browser console showed no errors.
- The owner then deleted that account. The operator's own account was not used.
- Not tried on production: a series of 26 events, a real phone, a screen reader and any browser other than Chromium. The automated tests cover 26 events.

Two log checks remain. An earlier build selected pnpm 12 from `package.json`, but the exact version was not recorded, and no look at the runtime logs after signed-in use is recorded. Hobby shows runtime logs for only about an hour, so both checks are part of the [next deployment](#4-opening-the-beta).

Hobby is for personal or non-commercial use. Charging students, now or later, needs a paid plan.

## 3. Before the first invitation

This list was checked against the repository and its records on December 29, 2026. An item under "Done" does not need to be repeated unless the thing it covers changes.

### Still open

The owner's checks are complete. These decisions and reviews are left:

- [ ] **Privacy review.** A qualified person has reviewed the notice in English and Bahasa Malaysia, and answered the [retention questions](SECURITY.md#retention-questions-for-the-privacy-review). The review covers storage outside Malaysia, the time Google takes to clear deleted files, the students' own confirmation of age, contact details, and that Vercel's data processing agreement names only its Pro and Enterprise plans. A fluent speaker has checked the Bahasa Malaysia text.
- [ ] **Final notice.** The reviewed notice is published in both languages, with the 18+ rule and the effective date, and `unconfirmed` is empty. This is the final M6 pull request.
- [ ] **Deployment.** The final version is deployed and passed its checks, as section 4 describes.
- [ ] **Go-live.** The owner approves inviting students.

### Done

| Requirement | Evidence |
| --- | --- |
| Hosting eligibility and cost | The beta is free and non-commercial, which Vercel Hobby allows. Hobby, Supabase Free and Gmail keep it at RM 0 per month, under the RM 30 cap |
| Engineering review | M5-02 is recorded in the [decision record](DECISIONS.md#m5-02-follow-up), and the owner reviewed and approved each M7A pull request |
| Framework and dependencies | On December 29, 2026, Next.js 16.5.3 was the latest stable release, no [advisory](https://github.com/vercel/next.js/security/advisories) was newer than its fixes, and `pnpm audit` was clean |
| Sign-in, invitations and password reset | The [hosted checklist](AUTH_SETUP.md#4-hosted-verification-checklist) passed for the beta by December 21, 2026, including delivery to an INTI mailbox, a refused used link and a reset that changed only its own account. The owner deferred four checks until after the beta, as the [technical debt](TECHNICAL_DEBT.md) lists |
| No tokens or passwords in logs | Checked in the Vercel and Supabase logs by December 21, 2026 |
| Inbox placement | Invitations can land in spam. The owner accepted this for the beta, and students are told beforehand |
| Accounts are separate | On December 21, 2026, a read-only script with ordinary sessions passed 32 checks on production. Writes against another account are tested only in the local database suites. Four stored-report checks and two email checks stay unverified, because no such records exist |
| Weekly reports | On December 21, 2026, a report finalized naturally on `unitools-kit-dev`, matched its expected figures and stayed unchanged. See the [README record](../README.md#m4-02b-execution-and-verification) |
| Weekly report emails | Deferred by the owner until after the beta, and off in production |
| Account deletion | On December 26, 2026, a fictional account was deleted on production. Only one password reset record of it was left, as [Security](SECURITY.md#what-a-deletion-leaves-behind) describes, and the operator's own account was identical, row by row |
| Audit logs | On December 24, 2026, the owner confirmed that writing audit logs to the database is off |
| Backup and restore | Production backups of December 24 and 28, 2026 passed their restore tests, and downloads from Google Drive matched the originals |
| Support mailbox | On December 29, 2026, a message from another address arrived, and a filter now keeps such mail out of spam |
| Backup account and passphrase | On December 29, 2026, the owner confirmed that the Google account is theirs alone with 2-Step Verification on, that the backup folder is not shared, and that the passphrase is kept outside that account and can be opened without the laptop |
| Sign-in limits | On December 29, 2026, the owner confirmed that `anyweek-prod` has the values in the [setup guide](AUTH_SETUP.md#3-smtp-needed-before-inviting-anyone). The owner accepted for the private beta that students [share them](TECHNICAL_DEBT.md) and can be signed out unexpectedly. Which address production shows to Supabase is still unverified |
| Beta plan | The owner approved the [plan](BETA_PLAN.md) on December 29, 2026 |
| Test accounts | Retained account R was deleted on December 21, 2026, and the owner confirmed deleting the last fictional production account after the December 28 checks. The operator's permanent account is never used for tests that delete data |
| Current version | `4d2cf9b` is deployed and passed its checks, as section 2 records |

## 4. Opening the beta

Do these in order, once the checks and reviews above are complete:

1. Make the changes that the privacy review asks for. A change to production data, such as removing old password reset records, needs its own approval.
2. Prepare the final pull request: the notice in both languages, the 18+ rule where students are invited to join, a corrected description of Supabase's sign-in records, an empty `unconfirmed`, and the updated tests. The current draft says that Supabase records the student's IP address and browser, but by design it [receives the server's](AUTH_SETUP.md#what-the-sign-in-limits-count), which is unverified on production. Before publishing the correction, the owner compares one of their own sign-ins in the Supabase logs, without copying any address. The effective date is in the code, so merge and deploy on that same day, or correct the date first.
3. Check the Next.js advisories and `pnpm audit` again.
4. If the newest backup is more than a week old, make a new one and test its restore.
5. After the owner's approval, the owner deploys the reviewed commit. Record it here, with `4d2cf9b9ac65659c1c7c3a6b96e644efb7523856` as the version to roll back to. The draft notice comes back with that version, so invite nobody while it is live.
6. Check the live site:
   - the signed-out checks pass, with the final notice in both languages and no draft mark;
   - the build log shows the pnpm version from `package.json`;
   - the owner signs in and out once, then checks within the hour that the runtime logs show no errors, tokens or passwords.
7. The owner approves going live.
8. Send the joining message. Invite a student only after receiving both of their statements: that they are 18 or over, and that they agree to the notice.
9. Invite one or two students first, then follow the [beta plan](BETA_PLAN.md).

## 5. While the beta runs

| When | What the operator does |
| --- | --- |
| Every few days | Read the support mailbox, including its spam folder, and answer messages within three days. Delete an account within 7 days of a request, and answer a request for a copy or a correction within 21 days |
| Every week | [Back up](BACKUP.md), test the restore, and delete backups that would pass 28 days. Sign in once, so that the Supabase project does not pause. Check the Next.js advisories |
| Every month | Delete [sent authentication emails and finished requests](BACKUP.md#monthly-mailbox-cleanup) that are more than 30 days old |

Stop inviting, and take the application offline if needed, when one student can see another's data, data is lost, or someone else gets into an account that runs AnyWeek. If the last release caused the problem, roll back to the version before it. Never undo a database migration to roll the application back.
