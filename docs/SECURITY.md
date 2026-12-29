# Security

## Identity and authorization

- Disable public self-registration. An authorized operator invites beta students manually through Supabase. Use Supabase Auth for email and password login, logout, and recovery. Restrict invitation and recovery redirects to approved application URLs.
- Resolve the session on the server and require authorization on every protected read and write. Use the session's user ID as the actor and verify ownership of target records and linked resources.
- Enable PostgreSQL RLS on user-owned tables. Enforce ownership for selects, inserts, updates, and deletes, with database constraints for same-owner references. Restrict report generation and email delivery writes to authorized server operations.
- The database foundation grants authenticated users only approved input columns and denies direct access to task history. Subject and task writes lock the active profile before acquiring row locks. The same profile row serializes account deactivation. Lifecycle operations verify the caller and target, and task history writes share the task transaction.

## Supabase development trust boundaries

Use the publishable key for ordinary browser and server operations. Validate user identity within the protected server operation using verified claims or a fresh Auth user lookup where required. A cookie or a value returned by `getSession()` alone cannot establish identity. Keep elevated keys, database credentials, and CLI status dumps out of application configuration, logs, and source control.

Disable public sign-up and anonymous sign-ins on the hosted development project. Allow only exact localhost callback URLs when needed. Reserve administrative access for authorized setup and cleanup, and keep production data out of development. An authorized operator can create fictional development accounts administratively. Required CI exercises configuration and session behavior without hosted services or credentials. When owned tables are introduced, test RLS using at least two fictional accounts and their ordinary user sessions.

The login and logout actions use fixed internal destinations. The dashboard verifies the signed-in identity on the server, and authenticated routes are private and non-cacheable. Login rejections use generic messages.

Invitation and recovery links open a page that only shows a password form, so link scanners cannot use the token up. Submitting it is one request that checks the password, verifies the token and saves the password for the link's account, so a password is never saved without a token verified in that same request. No cookie, session or earlier sign-in can substitute for it, and none carries authorization between requests. A used link cannot be used again. The application does not read the session's `amr` claim for this: Supabase records `otp` for every session created by `verifyOtp`, whatever the link type, and any one-time-password or magic-link session is treated as proof of email ownership. That is the application's own rule. Supabase Auth accepts a password update from any signed-in session called directly with the public publishable key, and its own settings `require_current_password` and `secure_password_change`, described in `supabase/config.jsonc`, are what limit that. Turn both on in the hosted project and verify them, as the setup guide lists. Saving a password revokes the account's other sessions, but an access token already issued keeps verifying until it expires, because tokens are stateless; Supabase rejects it for server-side calls once its session is gone. Reset requests answer alike for every address. The link carries its token in the URL fragment, which browsers do not send, so the token reaches the server only in the body of the submitted form and not in a logged URL. The link pages send no referrer, are noindex and are never cached. See the [setup guide](AUTH_SETUP.md).

Planner events grant authenticated users select and delete, and insert and update only on subject, kind, title, description, start and end. Owner, revision and timestamps are managed. Active-profile RLS and a same-owner subject foreign key match tasks and subjects. Planner writes take the owner's profile lock first. Internal trigger functions are not executable by client roles.

The M7A-02 migration, applied to production on December 28, 2026, also lets authenticated users insert the series fields and update the regular slot. They cannot change an event's series or place, or write the computed exception mark. The three series functions run with the caller's permissions, not as their owner, so row-level security and column grants still apply; only `authenticated` may call them. Another account's event and one that does not exist get the same answer. Scheduling rules such as weekly spacing are the application's, and a direct API call can break them only in the caller's own planner. See the [boundary](../supabase/README.md#what-the-database-guarantees-and-what-it-does-not).

The planner page verifies identity before streaming. Its server action verifies Auth claims on every call, sends an explicit allowlist of editable fields, and scopes edits and removals to the verified owner, event id and expected revision. For weekly events the server calculates every time, slot and place itself. Event ids and revisions from the form are only compared with the stored events. Overlap warnings read only the verified owner's events, and their confirmation is a hash of that student's own event ids and times, which means nothing for another account.

Weekly reports are readable only by their active owner and are never written by clients. Report generation runs in restricted security-definer functions that act only for the verified caller, take the owner's profile lock, and require READ COMMITTED isolation. Stored snapshots reject updates, and account deletion cascades them.

Weekly report emails are opt-in, and the database records the consent instant. Only the planned sender may process the queue: it needs a single-use run token that the scheduler issues and that expires after five minutes, and it may call only four claim, prepare, complete and event functions granted to `service_role`, which has no direct access to delivery tables. The Supabase secret key is a privileged credential held only by the sender, never by the application or sent through `pg_net`. Each attempt rechecks the active account, consent and a confirmed address that matches the one recorded when the email was scheduled. Delivery records store hashes rather than addresses, request bodies or tokens. Unsubscribe tokens must carry at least 256 bits of unpredictability from a cryptographically secure source; the planned sender derives each one with HMAC-SHA-256 under a 256-bit secret key so retries stay identical, and the database stores only their SHA-256 hashes, for a year, independent of delivery records. Raw tokens appear only in the email and are never logged or stored. See the [token requirements](../supabase/README.md#m4-03c-hosted-email-migration). Unsubscribing requires a write, so a read-only GET cannot do it. The emailed link opens a confirmation page that changes nothing; only its POST button or the RFC 8058 one-click POST endpoint unsubscribes, and neither reveals whether a token matched. The sender, an undeployed Edge Function, runs in dry run unless live mode and every live secret are configured, accepts nothing from callers but the run token, keeps the service role key for the Data API and the Resend key for Resend, and logs counts and fixed labels only. See the [sender record](../supabase/README.md#m4-03e1-weekly-email-sender). The weekly email preference is changed only through a server action that verifies Auth claims on every request, writes only `weekly_email_enabled` for the verified owner, and refuses to opt in while delivery is not configured. Students see only the status columns of their own report emails. Once the sender passes the final pre-send check, an opt-out committed afterwards cannot recall that email; the database cancels everything still queued.

## Framework security

Keep Next.js on a release that fixes every published advisory for the installed line, reviewed under the pnpm release-age and supply-chain policies. SEC-01 upgraded to 16.5.3 for the [December 2026 advisories](DECISIONS.md#sec-01-december-nextjs-security-maintenance). Keep the conditions that placed the application outside them, which regression tests pin: the default build output directory, no `next/image` or remote image sources, local fonts only, Proxy matchers without query conditions, identity checks in every protected page and action rather than only in the Proxy, fixed internal redirect targets, and Route Handlers that do not stream. Changing any of them needs a security review.

## Input, secrets, and abuse prevention

- Validate inputs server-side, including identifiers, string lengths, priority values, IANA timezones, and date ranges. Use database constraints for invariants. Zod is proposed for input validation.
- Keep privileged Supabase credentials, provider API keys, and scheduler secrets in server-only environment configuration. Keep environment files out of Git and use placeholders in tracked examples. Redact tokens, passwords, and sensitive account details from logs.
- Apply rate limits to authentication and password recovery using Supabase controls where appropriate. Protect sensitive application endpoints, including deletion and the scheduler trigger, with authentication and suitable rate limits. Review quotas and retry behavior before beta. Supabase counts sign-in limits per IP address and by design [sees the application's servers, not the students](AUTH_SETUP.md#what-the-sign-in-limits-count), so students share those limits. This is unverified on production. The owner accepted it for the private beta, and it must be reassessed before AnyWeek expands beyond it. Keep authentication errors from revealing whether an account exists.

## Beta privacy commitments

The [privacy notice](../src/app/privacy/page.tsx) is public and describes the data the application stores, its processors and deletion on request. Only students aged 18 or over may join. Before inviting anyone, get their written confirmation of age and their agreement to the notice, keep both while the account exists, and never ask for a date of birth or an identity card. Use the database only to fix a problem or answer a student's request, as the notice says, and never to measure how students use AnyWeek. During the beta, act on a deletion or copy request only when it comes from the account's own email address and is confirmed by a reply from it. Never act on a request received another way. The landing page's sample week must stay isolated from real data and from the server-gated preview.

## Account deletion

The application cannot delete accounts. In the private beta, **Ask to delete my account** in Settings opens an email to the contact address, and an operator acts on it within the 7 days that the privacy notice states:

1. Act only on a request that came from the account's own address and that a reply from it confirmed.
2. In the Supabase Dashboard for `anyweek-prod`, under Authentication, Users, find the account by that exact address and delete it. The operator's own permanent account is never deleted.
3. Foreign keys remove the profile, subjects, tasks, task history, planner events, reports, email records, sessions with their sign-in method records, and sign-in identities with it. Confirm with read-only checks that only the records listed below are left of the account, and that no other account changed.
4. The account stays in encrypted backups until they expire. After a restore, delete it again, as the [backup runbook](BACKUP.md) describes.

On December 26, 2026, this was tested on production with the fictional test account. Only one password reset record of it was left, and the operator's own account was identical, row by row.

### What a deletion leaves behind

On December 24, 2026, read-only queries on `anyweek-prod`, which returned totals only, and local rehearsals with the official Auth service on fictional data showed:

| Record | Content | What we know about how long it stays |
| --- | --- | --- |
| Password reset records, `auth.flow_state` | The account's internal ID and reset codes, but no email address. Potentially identifiable, not anonymous: while a backup or log still holds the same ID beside the email address, the record can be linked to the person | No foreign key: they survived the deletion in the rehearsal and on production. Production still held two on December 24, from December 20 and 21, so they are not cleared within a day or two. Whether they ever expire is not confirmed |
| Supabase's Auth logs, outside the database | Sign-ins and account changes with the email address and ID, including the deletion itself | Visible to us for [24 hours on Supabase Free](https://supabase.com/pricing). Events read on December 20 could no longer be read on December 24. That shows when we lose sight of them, not that Supabase deletes them. Its internal retention is not verified |
| Auth audit table, `auth.audit_log_entries` | The same events, if [writing them to the database](https://supabase.com/docs/guides/auth/audit-logs) is on | Empty on production, and the database's counters, which can be reset, show no inserts. The owner confirmed on December 24, 2026 that writing is off. That does not prove that it was never on. If it were on, entries would have no foreign key and no documented expiry |
| Encrypted backups | The whole database at the time of the backup | 28 days, as the [backup runbook](BACKUP.md) describes |

Keep writing audit logs to the database off. Turning it on needs a retention rule and a new privacy notice first. Never delete or change audit logs or reset records on production without the owner's approval.

### Open legal questions

Nobody with legal training has reviewed AnyWeek or its notice, and these points are not settled. On December 29, 2026, the owner accepted them for a free, non-commercial beta with 5–10 adult friends:

- **Does the Personal Data Protection Act 2010 apply?** It covers personal data in "commercial transactions". A free hobby project points away from that, but we found no clear exemption, so AnyWeek does not claim one.
- **Contact details.** If the Act applies, the notice may need a contact phone number. It gives an email address only.
- **Contracts with providers.** We found no data processing terms for a personal Gmail or Google Drive account, and Vercel's name only its paid plans.
- **Data abroad.** The notice names Singapore and the United States and asks for agreement. Whether that is enough is not confirmed.
- **What stays after a deletion.** Reset records keep an internal ID, Supabase does not say when its logs are deleted, and Google can take about six months to clear backups. The notice says so.
- **Bahasa Malaysia.** No fluent speaker has checked the translation yet.

Get advice before charging, inviting strangers or anyone under 18, or going past 10 people.

### Later self-service deletion

It must verify the user's identity on the server, prevent further access and sends, be retryable if a step fails, and handle pending email and provider records.

## Security testing

Verify invite-only registration, trusted recovery redirects, unauthenticated access rejection, and RLS and ownership isolation using two accounts. Cover cross-account reads and writes, invalid input, rate limits, unauthorized scheduler calls, and deletion with pending report delivery. Review staged files and production configuration for secrets before release.
