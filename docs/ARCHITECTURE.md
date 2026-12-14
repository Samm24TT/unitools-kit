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

## Hosted Supabase development foundation

The browser client and request-scoped server client both use the configured publishable key. Configuration is validated when a client is requested. With both settings absent, public pages and the fictional preview continue to work independently. The server client reads Next.js cookies inside a server-only module. The server-only refresh helper calls `getClaims()`, forwards updated request cookies, and preserves response cookies and cache headers. Refresh failures return an unverified result that callers can reject. The Next.js proxy refreshes sessions on login and dashboard routes and marks their responses private and non-cacheable. The dashboard verifies claims at its server entry point. Login and logout use server actions and fixed internal destinations. The landing page and fictional preview remain independent of Auth.

Use the dedicated hosted Free development project with fictional accounts. Required GitHub verification builds and tests without Supabase. Local Docker is optional.

### Migrations and generated types

Use reviewed SQL migrations in `supabase/migrations/` as the schema source of truth. There are no application migrations in this milestone. For future schema work, authenticate privately, use `pnpm exec supabase projects list` to match the development project name and reference to the Dashboard, and set `$devRef` explicitly in PowerShell. Confirm that it matches the application URL and is the development project before each operation.

1. Create a migration with `pnpm exec supabase migration new <name>`.
2. Check remote history with `pnpm exec supabase migration list "--remote=$devRef"`. Resolve unexplained divergences before proceeding.
3. Review `pnpm exec supabase db push "--remote=$devRef" --dry-run` before an authorized development apply with `pnpm exec supabase db push "--remote=$devRef"`. Production migration execution requires separate authorization.
4. Generate types with `pnpm exec supabase gen types typescript --schema public "--remote=$devRef"`. Save successful output as UTF-8 and review and commit it with the migration. Verify each owned schema with two fictional users and their ordinary sessions, including cross-owner reads, writes, and references.

## Scheduled reporting

The scheduled workflow checks which users are due near Monday 8 AM in their configured IANA timezone. It resolves the previous completed local week, reads task lifecycle information, and finalizes one historical report per user and week. Report generation supports in-app history regardless of the user's email preference. Capture the report's timezone and UTC boundaries to support stable history.

Check current email preferences and account status before sending. Track delivery per report, claim work atomically, and distinguish confirmed sends from failed or uncertain ones. Reconcile uncertain provider outcomes before retrying to reduce duplicate sends. Resend is a proposed provider. Scheduler selection, cadence, retry behavior, and provider idempotency support need review. See [Data model](DATA_MODEL.md).

## Deployment

Use a public GitHub repository for source control and pnpm for dependency management. Keep production student data and privileged configuration private. The Verify workflow runs continuous integration on GitHub Actions. Vercel is the preferred hosting candidate, subject to commercial-use eligibility and verification that hosting, scheduling, Supabase, and email fit within RM 30 per month. Evaluate scheduling support and secret configuration before selecting a hosting plan. See [Decisions](DECISIONS.md).
