# Conceptual data model

The field lists describe proposed responsibilities. M2 will review the physical schema and migration design.

| Entity | Ownership and proposed data |
| --- | --- |
| `profiles` | One profile per Supabase Auth user, keyed by that user's ID. Stores profile settings, IANA timezone, and weekly email preference. |
| `subjects` | Owned by one user. Stores the subject name and timestamps. Tasks may reference a subject owned by the same user. |
| `tasks` | Owned by one user, with an optional same-owner subject. Stores task details, priority, current completion state, optional deadline, and timestamps. Historical lifecycle facts require durable storage. |
| `planner_events` | Owned by one user. Stores event title, start and end instants, and timestamps. The weekly planner also reads deadlines from tasks. |
| `weekly_reports` | Owned by one user. Stores the local week start date, reporting timezone, resolved UTC bounds, calculation timestamp, and finalized metrics. Enforce one report per owner and local week start date. |
| `email_deliveries` | Associated with a weekly report and its owner. Stores delivery state and attempt timestamps, and a provider reference when available. Enforce a single logical email delivery per report with retries tied to that record. |

## Ownership and time

- Link owned records to the Supabase Auth user identity and enforce same-owner references in the database. Apply RLS to user-facing access. Restrict report generation and delivery bookkeeping to authorized server operations.
- Store instants in UTC using PostgreSQL `timestamptz`. Store IANA timezone identifiers separately, defaulting profiles to `Asia/Kuala_Lumpur`. Convert instants to local time for display, planner placement, report boundaries, and delivery scheduling.
- Define each reporting week as Monday 00:00 inclusive to the following Monday 00:00 exclusive in the user's timezone. Resolve both local boundaries into UTC independently so daylight-saving transitions are handled correctly. Query the half-open interval `[week_start_utc, week_end_utc)`.
- Store each finalized report's local week date, reporting timezone, and resolved bounds so later changes to profile timezone leave that report's period intact.

## Historical accuracy and deletion

Reliable weekly reports need historical task lifecycle facts, including creation, completion, reopening, edits relevant to report metrics, and deletion. The system must preserve enough information to compute the completed week's metrics even when a task changes or is deleted before report generation. Finalized report metrics must remain stable after later changes. M2 engineering review will choose the persistence strategy and define how lifecycle data is captured consistently with task writes.

Account deletion must address the auth identity, profile, owned academic data, task lifecycle data, reports, and delivery records. The deletion design must also define how pending sends are canceled and how provider or backup copies are handled. See [Security](SECURITY.md).
