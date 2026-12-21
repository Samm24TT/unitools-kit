# Beta deployment preparation

This is the M6 plan for the private beta at RM 0 per month. The production database is migrated, authentication is configured and the application is deployed, as sections 1 and 2 record. Section 3 lists what must still pass before the first invitation. Each step needs the owner's approval, and only the owner types passwords and keys.

## Planned services

The product owner chose these on December 20, 2026. A row stays unverified until its check passes. Then remove the matching detail from `unconfirmed` in [`product.ts`](../src/lib/product.ts), which also removes its mark from the public pages.

| Detail | Plan | Status | Check |
| --- | --- | --- | --- |
| `contactEmail` | `anyweek.support@gmail.com` | **Unverified** | The owner controls the mailbox, and a message from another address arrives. |
| `domain` | `anyweek-app.vercel.app` | Verified December 20, 2026 | The name is assigned to the owner's Vercel project, which serves the application there. `anyweek.vercel.app` belongs to an unrelated app. Public pages keep the mark until an application change removes it. |
| `host` | Vercel Hobby | **Unverified** | The account exists and section 2 is complete. |
| `dataRegion` | Separate Supabase Free project in Singapore (`ap-southeast-1`) | Verified December 20, 2026 | The project's settings show the region. Public pages keep the mark until an application change removes it. |
| `emailProvider` | Gmail SMTP | **Unverified** | The [hosted checklist](AUTH_SETUP.md#4-hosted-verification-checklist) passes, including delivery to a real INTI address. |
| `privacyDate` | Not chosen | **Owner to decide** | The owner sets the date after the privacy review. |

## 1. Production database

- [x] The owner created the production project, `anyweek-prod`, in Singapore. `unitools-kit-dev`, its test data and account R are unchanged.
- [x] With approval, the four migrations were applied in order and the catalog was confirmed. See the [production record](../supabase/README.md#m6-02-production-database-migration).
- [x] Follow the [authentication setup](AUTH_SETUP.md) in its order: settings, SMTP, then templates. Check every setting in its table against the project. The owner configured all three on December 20, 2026. A read-only comparison that day matched the settings table, including both password-update settings, the Site URL and the single redirect URL.

Do not push `supabase/config.jsonc`: it holds local defaults that are weaker than the hosted settings need to be.

Free projects can pause after about a week of low activity, such as a semester break, and have no daily backups to rely on. The preflight found no backup or point-in-time recovery for `anyweek-prod`. Before inviting students, the owner decides how often to export the data, where exports are kept and for how long. The privacy notice must then say so, and a deletion request must cover the exports.

## 2. Vercel project

1. Before connecting the repository, turn off model training under Team Settings, Data Preferences. Hobby allows it by default.
2. Import the repository. [`vercel.json`](../vercel.json) runs functions in Singapore and turns off automatic Git deployments, so merging to `main` does not publish anything. If the import itself starts a deployment, it has no Supabase values and nobody can sign in.
3. Check that the project uses Node.js 22, which `package.json` requests. To build with the pinned pnpm, set `ENABLE_EXPERIMENTAL_COREPACK` to `1`.
4. Set these for **Production** only, so preview builds never reach student data:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | The production project's URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Its publishable key, never a secret or service-role key |
| `ENABLE_UI_PREVIEW` | `false` |
| `WEEKLY_EMAIL_DELIVERY` | Leave unset. Weekly emails are deferred until after the beta. |

5. With approval, deploy a reviewed `main` commit by hand from the Vercel Dashboard.

On December 20, 2026, the owner deployed the application to production at `https://anyweek-app.vercel.app`. The first invitation then failed with "Your password could not be saved" without using the link. Read-only production logs showed that no request reached Supabase Auth, and a local reproduction gave the same message only when the Supabase variables were missing or invalid, so check both variables and redeploy after changing them. The owner's later tests passed.

Hobby is for personal or non-commercial use. Charging students, now or later, needs a paid plan.

## 3. Before the first invitation

- [x] An independent engineering review of M5-02 is recorded in the [decision record](DECISIONS.md#m5-02-follow-up).
- [ ] Every detail above is confirmed and `unconfirmed` is empty.
- [ ] A qualified person has reviewed the privacy notice, including storage outside Malaysia, students under 18, and that Vercel's data processing agreement covers only its Pro and Enterprise plans.
- [ ] The [Next.js advisories](https://github.com/vercel/next.js/security/advisories) list nothing newer than the installed release fixes.
- [ ] The hosted authentication checklist passes. The owner confirmed invitation acceptance with password creation, sign-in and sign-out, and password recovery with the old password refused. The other items, including delivery to an INTI address, a refused direct password update and logs without tokens, are open.
- [ ] Invitation emails reach the inbox. On December 20, 2026, a production invitation from the Gmail sender landed in spam. Unresolved.
- [ ] Two fictional accounts cannot read or change each other's data. The owner confirmed this in the interface on production. Direct Data API requests between the accounts have not been tested.
- [ ] Deleting a fictional account in Supabase removes its data.
- [x] A finalized weekly report is verified on a hosted project. On December 21, 2026, retained account R's report on `unitools-kit-dev` finalized naturally, matched its documented figures and stayed unchanged after a later task change. See the [README record](../README.md#m4-02b-execution-and-verification).
- [ ] The export decision in section 1 is made and followed once.
- [ ] The owner approves going live. Invite one or two students first.
