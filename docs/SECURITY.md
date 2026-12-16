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

Planner events grant authenticated users select and delete, and insert and update only on subject, kind, title, description, start and end. Owner, revision and timestamps are managed. Active-profile RLS and a same-owner subject foreign key match tasks and subjects. Planner writes take the owner's profile lock first. Internal trigger functions are not executable by client roles.

The planner page verifies identity before streaming. Its server action verifies Auth claims on every call, sends an explicit allowlist of editable fields, and scopes edits and removals to the verified owner, event id and expected revision.

Weekly reports are readable only by their active owner and are never written by clients. Report generation runs in restricted security-definer functions that act only for the verified caller, take the owner's profile lock, and require READ COMMITTED isolation. Stored snapshots reject updates, and account deletion cascades them.

## Input, secrets, and abuse prevention

- Validate inputs server-side, including identifiers, string lengths, priority values, IANA timezones, and date ranges. Use database constraints for invariants. Zod is proposed for input validation.
- Keep privileged Supabase credentials, provider API keys, and scheduler secrets in server-only environment configuration. Keep environment files out of Git and use placeholders in tracked examples. Redact tokens, passwords, and sensitive account details from logs.
- Apply rate limits to authentication and password recovery using Supabase controls where appropriate. Protect sensitive application endpoints, including deletion and the scheduler trigger, with authentication and suitable rate limits. Review quotas and retry behavior before beta. Keep authentication errors from revealing whether an account exists.

## Account deletion

Confirm the request and verify the current user's identity before executing deletion from the server. Prevent further access and sends, clean up owned data and the auth identity, and make the workflow retryable if a step fails. Define handling for pending email, provider records, and backup retention before beta.

## Security testing

Verify invite-only registration, trusted recovery redirects, unauthenticated access rejection, and RLS and ownership isolation using two accounts. Cover cross-account reads and writes, invalid input, rate limits, unauthorized scheduler calls, and deletion with pending report delivery. Review staged files and production configuration for secrets before release.
