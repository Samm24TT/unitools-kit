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

Invitation and recovery links open a page that changes nothing; only its POST verifies the token, so link scanners cannot use it up. Verification arms one session, by an HttpOnly cookie holding its id, to set a password without the current one, and the password page and action check that marker and the verified identity on the server. Reset requests answer alike for every address. The link pages send no referrer, are noindex and are never cached, and tokens are not logged. See the [setup guide](AUTH_SETUP.md).

Planner events grant authenticated users select and delete, and insert and update only on subject, kind, title, description, start and end. Owner, revision and timestamps are managed. Active-profile RLS and a same-owner subject foreign key match tasks and subjects. Planner writes take the owner's profile lock first. Internal trigger functions are not executable by client roles.

The planner page verifies identity before streaming. Its server action verifies Auth claims on every call, sends an explicit allowlist of editable fields, and scopes edits and removals to the verified owner, event id and expected revision.

Weekly reports are readable only by their active owner and are never written by clients. Report generation runs in restricted security-definer functions that act only for the verified caller, take the owner's profile lock, and require READ COMMITTED isolation. Stored snapshots reject updates, and account deletion cascades them.

Weekly report emails are opt-in, and the database records the consent instant. Only the planned sender may process the queue: it needs a single-use run token that the scheduler issues and that expires after five minutes, and it may call only four claim, prepare, complete and event functions granted to `service_role`, which has no direct access to delivery tables. The Supabase secret key is a privileged credential held only by the sender, never by the application or sent through `pg_net`. Each attempt rechecks the active account, consent and a confirmed address that matches the one recorded when the email was scheduled. Delivery records store hashes rather than addresses, request bodies or tokens. Unsubscribe tokens must carry at least 256 bits of unpredictability from a cryptographically secure source; the planned sender derives each one with HMAC-SHA-256 under a 256-bit secret key so retries stay identical, and the database stores only their SHA-256 hashes, for a year, independent of delivery records. Raw tokens appear only in the email and are never logged or stored. See the [token requirements](../supabase/README.md#m4-03c-hosted-email-migration). Unsubscribing requires a write, so a read-only GET cannot do it. The emailed link opens a confirmation page that changes nothing; only its POST button or the RFC 8058 one-click POST endpoint unsubscribes, and neither reveals whether a token matched. The sender, an undeployed Edge Function, runs in dry run unless live mode and every live secret are configured, accepts nothing from callers but the run token, keeps the service role key for the Data API and the Resend key for Resend, and logs counts and fixed labels only. See the [sender record](../supabase/README.md#m4-03e1-weekly-email-sender). The weekly email preference is changed only through a server action that verifies Auth claims on every request, writes only `weekly_email_enabled` for the verified owner, and refuses to opt in while delivery is not configured. Students see only the status columns of their own report emails. Once the sender passes the final pre-send check, an opt-out committed afterwards cannot recall that email; the database cancels everything still queued.

## Framework security

Keep Next.js on a release that fixes every published advisory for the installed line, reviewed under the pnpm release-age and supply-chain policies. SEC-01 upgraded to 16.5.3 for the [December 2026 advisories](DECISIONS.md#sec-01-december-nextjs-security-maintenance). Keep the conditions that placed the application outside them, which regression tests pin: the default build output directory, no `next/image` or remote image sources, local fonts only, Proxy matchers without query conditions, identity checks in every protected page and action rather than only in the Proxy, fixed internal redirect targets, and Route Handlers that do not stream. Changing any of them needs a security review.

## Input, secrets, and abuse prevention

- Validate inputs server-side, including identifiers, string lengths, priority values, IANA timezones, and date ranges. Use database constraints for invariants. Zod is proposed for input validation.
- Keep privileged Supabase credentials, provider API keys, and scheduler secrets in server-only environment configuration. Keep environment files out of Git and use placeholders in tracked examples. Redact tokens, passwords, and sensitive account details from logs.
- Apply rate limits to authentication and password recovery using Supabase controls where appropriate. Protect sensitive application endpoints, including deletion and the scheduler trigger, with authentication and suitable rate limits. Review quotas and retry behavior before beta. Keep authentication errors from revealing whether an account exists.

## Account deletion

Confirm the request and verify the current user's identity before executing deletion from the server. Prevent further access and sends, clean up owned data and the auth identity, and make the workflow retryable if a step fails. Define handling for pending email, provider records, and backup retention before beta.

## Security testing

Verify invite-only registration, trusted recovery redirects, unauthenticated access rejection, and RLS and ownership isolation using two accounts. Cover cross-account reads and writes, invalid input, rate limits, unauthorized scheduler calls, and deletion with pending report delivery. Review staged files and production configuration for secrets before release.
