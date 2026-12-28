# Beta deployment preparation

This is the M6 plan for the private beta at RM 0 per month. The production database is migrated, authentication is configured and the application is deployed, as sections 1 and 2 record. Section 3 lists what must still pass before the first invitation. Each step needs the owner's approval, and only the owner types passwords and keys.

## Planned services

The product owner chose these on December 20, 2026. A row stays unverified until its check passes. Then remove the matching detail from `unconfirmed` in [`product.ts`](../src/lib/product.ts), which also removes its mark from the public pages.

| Detail | Plan | Status | Check |
| --- | --- | --- | --- |
| `contactEmail` | `anyweek.support@gmail.com` | **Unverified** | The owner controls the mailbox, and a message from another address arrives. |
| `domain` | `anyweek-app.vercel.app` | Verified December 20, 2026 | The name is assigned to the owner's Vercel project, which serves the application there. `anyweek.vercel.app` belongs to an unrelated app. Unmarked on public pages. |
| `host` | Vercel Hobby | **Unverified** | The account exists and section 2 is complete. |
| `dataRegion` | Separate Supabase Free project in Singapore (`ap-southeast-1`) | Verified December 20, 2026 | The project's settings show the region. Unmarked on public pages. |
| `emailProvider` | Gmail SMTP | **Unverified** | The [hosted checklist](AUTH_SETUP.md#4-hosted-verification-checklist) passes, including delivery to a real INTI address. |
| `privacyDate` | Not chosen | **Owner to decide** | The owner sets the date after the privacy review. |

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
- The next deployment of `main` with weekly events needs the M7A-02 migration, which production has had since December 28, 2026. It changes no variables. If it fails, roll back to the version deployed now, which works with the migration, and leave the migration in place.
- The deployed commit is `36c733f6a9f636916b909c5841567aebad116595`, after its CI passed. It replaced `09f22015059ed678368d96cdb4b29ac7c28899aa`, the version to roll back to: no migration or variable name changed between them.
- All 21 signed-out checks passed on the live site: public pages, sign-in redirects, unavailable previews, the current draft privacy notice and enforced HTTPS. The owner's signed-in checks with the fictional test account passed too: every page, adding and removing a task and an event, weekly emails unavailable, and sign-out.

Two details are not recorded yet: the exact pnpm version in the new build's log, where an earlier build selected pnpm 12 from `package.json`, and a look at the runtime logs from the signed-in checks.

Hobby is for personal or non-commercial use. Charging students, now or later, needs a paid plan.

## 3. Before the first invitation

- [x] An independent engineering review of M5-02 is recorded in the [decision record](DECISIONS.md#m5-02-follow-up).
- [ ] Every detail above is confirmed and `unconfirmed` is empty. The domain and data region are confirmed and unmarked. The contact mailbox, host, email provider and effective date remain.
- [ ] A qualified person has reviewed the privacy notice, which now states the 28-day backup retention, the encrypted backup copy in Google Drive and the monthly mailbox cleanup, including storage outside Malaysia, the time Google takes to clear deleted files, the open [retention questions](SECURITY.md#retention-questions-for-the-privacy-review), students under 18, and that Vercel's data processing agreement covers only its Pro and Enterprise plans.
- [x] The [Next.js advisories](https://github.com/vercel/next.js/security/advisories) list nothing newer than the installed release fixes. Reviewed December 21, 2026: 16.5.3 includes every fix published so far, and `pnpm audit` is clean.
- [x] The hosted authentication checklist passes for the beta. By December 21, 2026: invitation delivery to an INTI mailbox, with the link intact after university link scanning; acceptance, sign-in and sign-out; identical answers to reset requests for an account and for an address without one; a reset that changed only its own account, ended that account's other sessions and refused the old password; a used link refused; a direct password update refused with `current_password_required`; and no tokens or passwords in Vercel or Supabase logs. The owner deferred four checks until after the beta, as the [technical debt](TECHNICAL_DEBT.md) lists.
- [x] Inbox placement is decided. Invitations from the Gmail sender can land in spam, as one did on December 20, 2026. The owner accepted this for the private beta: students are told beforehand to check spam and mark the email as not spam. A sender with a verified domain fixes it after the beta.
- [x] Two accounts cannot read each other's data. The owner confirmed this in the interface, and on December 21, 2026 a read-only script using ordinary sessions passed 32 checks on production, with 0 failures. Write attempts against another account run only in the disposable local database tests. Four stored-report checks and two email checks stay unverified, because no stored reports or email records exist.
- [x] Deleting a fictional account in Supabase removes its data, except the records that [Security](SECURITY.md#what-a-deletion-leaves-behind) lists. On December 26, 2026, the owner deleted the fictional test account on production. Read-only snapshots before and after showed that only one password reset record of it was left and that the operator's own account was identical, row by row. That account is never used for such tests.
- [x] A finalized weekly report is verified on a hosted project. On December 21, 2026, retained account R's report on `unitools-kit-dev` finalized naturally, matched its documented figures and stayed unchanged after a later task change. See the [README record](../README.md#m4-02b-execution-and-verification).
- [x] The export decision in section 1 is made, and a production backup passed its restore test. On December 24, 2026, a backup of `anyweek-prod` passed all 16 coverage checks and all 54 checks of the isolated local restore test.
- [ ] The Google account for backups is ready, as the [runbook](BACKUP.md#copying-a-backup-to-google-drive) requires: owned by the owner alone, 2-Step Verification on, and the passphrase kept outside it.
- [x] The owner uploaded the tested backup's `.gpg` and `.sha256` files to Google Drive by hand, and on December 24, 2026 a fresh download of both matched the originals exactly. The owner then approved deleting the two earlier backups, which could not be restored, and the downloaded files.
- [x] Retained account R is deleted. The owner deleted it on December 21, 2026, and read-only counts found no rows left in Auth, application, private email or storage tables.
- [x] The owner confirmed in the Supabase Dashboard, under Authentication, Audit Logs, that writing audit logs to the database is off. Checked December 24, 2026, without changing it.
- [x] The reviewed `main` is deployed and passed its smoke tests, as section 2 records.
- [ ] The owner approves going live. Invite one or two students first.
