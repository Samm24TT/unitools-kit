# Architecture

## Modular monolith

One Next.js App Router application serves the web UI and server workflows. Organize code by capability, with modules for identity and settings, tasks and subjects, the planner, and reporting and delivery. Use shared authorization, database access, and timezone logic where needed.

| Layer | Responsibilities |
| --- | --- |
| React and Tailwind CSS | Render the mobile-first interface. Use client components for interactions that require browser state, such as calendar controls. |
| Next.js server | Resolve the Supabase session, validate input, authorize requests, and orchestrate feature operations. Use server-rendered reads and server actions or route handlers for appropriate workflows. |
| Supabase Auth and PostgreSQL | Manage email and password identities and sessions. Persist owned records and enforce access with RLS and database constraints. |

## Server-side trust boundaries

Treat browser input, route parameters, and claimed ownership as untrusted. Derive the actor from a verified server-side session. Use the actor's session for ordinary database reads and writes so RLS applies. Keep privileged credentials in server-only configuration and isolate their use to narrowly scoped operations that require them, such as account deletion or cross-user report processing. Authenticate the scheduler's trigger and keep privileged client code out of browser bundles. See [Security](SECURITY.md).

The fictional UI preview lives under /preview and supports only the design review. The Next.js server checks ENABLE_UI_PREVIEW before rendering every preview destination and defaults to 404. Production feature routes will use their own authenticated entry points.

## Local Supabase foundation

The browser client and request-scoped server client both use the configured publishable key. Configuration is validated when a client is requested. With both settings absent, public pages and the fictional preview continue to work independently. The server client reads Next.js cookies inside a server-only module. The server-only refresh helper calls `getClaims()`, forwards updated request cookies, and preserves response cookies and cache headers. Refresh failures return an unverified result that callers can reject. The Next.js proxy will be activated with the first session-bearing route. Its request filter must leave the landing page and fictional preview independent of Auth.

Start the local stack on the loopback-only Docker network documented in the README. The protected GitHub verification job builds and tests the application without Supabase. Local integration checks use a separate developer-started stack and fictional accounts.

### Migrations and generated types

Use reviewed SQL migrations in `supabase/migrations/` as the schema source of truth when schema work begins. Create each migration with `pnpm exec supabase migration new <name>`, then verify the migration chain against a disposable local database. Generate the `public` schema TypeScript types from that migrated local database with `pnpm exec supabase gen types typescript --schema public` and commit the generated types with the corresponding migrations. This foundation introduces configuration but has no application schema migration. Hosted migration application needs separate approval.

## Scheduled reporting

The scheduled workflow checks which users are due near Monday 8 AM in their configured IANA timezone. It resolves the previous completed local week, reads task lifecycle information, and finalizes one historical report per user and week. Report generation supports in-app history regardless of the user's email preference. Capture the report's timezone and UTC boundaries to support stable history.

Check current email preferences and account status before sending. Track delivery per report, claim work atomically, and distinguish confirmed sends from failed or uncertain ones. Reconcile uncertain provider outcomes before retrying to reduce duplicate sends. Resend is a proposed provider. Scheduler selection, cadence, retry behavior, and provider idempotency support need review. See [Data model](DATA_MODEL.md).

## Deployment

Use a public GitHub repository for source control and pnpm for dependency management. Keep production student data and privileged configuration private. The Verify workflow runs continuous integration on GitHub Actions. Vercel is the preferred hosting candidate, subject to commercial-use eligibility and verification that hosting, scheduling, Supabase, and email fit within RM 30 per month. Evaluate scheduling support and secret configuration before selecting a hosting plan. See [Decisions](DECISIONS.md).
