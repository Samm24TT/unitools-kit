# Conceptual data model

The field lists describe proposed responsibilities. M2 will review the physical schema and migration design.

## M2-04B foundation

The migration defines profiles, subjects, tasks and append-only task history. Priorities are low (1), medium (2, default) and high (3). Tasks start pending, can move to in progress or completed, and reopen to pending. Completion timestamps and report revisions are maintained by database triggers. The composite foreign keys enforce same-owner subject and history links.

Removing a subject detaches its tasks in the same transaction. Removing a task clears its title, description and live subject reference, preserving the minimal task row and report history. Auth account deletion cascades through owned records. History retention and reporting boundary rules remain open, including how to allocate events when reporting timezones change. The profile stores timezone schedule changes for the following reporting week and defaults email delivery to disabled. Planner, reporting and email tables remain deferred.

## M3-03B planner events

`planner_events` stores owner-scoped class, study and other events with a trimmed title, optional description, optional same-owner subject, and finite UTC start and end instants. An event ends after it starts and lasts at most 168 elapsed hours. Every meaningful edit advances its revision. Removing a subject keeps its events and clears their subject. Deleting an event removes it without history. Account deletion cascades events. Planner deadlines are read from live tasks rather than copied.

## M7A-02 planner series

A weekly repeating event is stored as up to 26 ordinary events that share a `series_id`. Each keeps its place in the series and its regular slot, and the database computes whether it was moved away from that slot. There is no separate series record: a series exists while any of its events does. The [Supabase notes](../supabase/README.md#m7a-02-planner-series-database) state which rules the database guarantees and which belong to the [application](../src/lib/planner-series.ts). Production has had the migration since December 28, 2026.

## M4-01B weekly reports

`weekly_reports` stores one immutable snapshot per owner and ended reporting period. Snapshots are computed from `task_history` by restricted database functions and frozen with the subject names available at finalization. The current period is computed on request and never stored. Task inserts now stamp `created_at` from the clock after the owner's profile lock, so every history timestamp is assigned under that lock. Account deletion cascades reports.

| Entity | Ownership and proposed data |
| --- | --- |
| `profiles` | One profile per Supabase Auth user, keyed by that user's ID. Stores profile settings, IANA timezone, the weekly email preference, and the database-recorded instant the student last opted in. |
| `subjects` | Owned by one user. Stores the subject name and timestamps. Tasks may reference a subject owned by the same user. |
| `tasks` | Owned by one user, with an optional same-owner subject. Stores task details, priority, current completion state, optional deadline, and timestamps. Historical lifecycle facts require durable storage. |
| `planner_events` | Owned by one user. Stores event title, start and end instants, optional series membership with a regular slot, and timestamps. The weekly planner also reads deadlines from tasks. |
| `weekly_reports` | Owned by one user. Stores the period's canonical UTC start and end, reporting timezone, first and last local dates, finalization timestamp, metrics version, and immutable metrics. Enforce one report per owner and period start. Local dates are not unique across timezone changes. |
| `email_deliveries` | Owned by one user and tied to one finalized report, at most once. Stores an immutable totals-only payload, SHA-256 hashes of the recipient, first provider request and unsubscribe token, delivery state, attempt count and timestamps, a lease, and the provider message id once accepted. Students can read only the status and its times. Purged after 90 days, leaving a per-report tombstone so cleanup never requeues a report. |

## Ownership and time

- Link owned records to the Supabase Auth user identity and enforce same-owner references in the database. Apply RLS to user-facing access. Restrict report generation and delivery bookkeeping to authorized server operations.
- Store instants in UTC using PostgreSQL `timestamptz`. Store IANA timezone identifiers separately, defaulting profiles to `Asia/Kuala_Lumpur`. Convert instants to local time for display, planner placement, report boundaries, and delivery scheduling.
- Define each reporting week as Monday 00:00 inclusive to the following Monday 00:00 exclusive in the user's timezone. Resolve both local boundaries into UTC independently so daylight-saving transitions are handled correctly. Query the half-open interval `[week_start_utc, week_end_utc)`.
- Store each finalized report's local week date, reporting timezone, and resolved bounds so later changes to profile timezone leave that report's period intact.

## Historical accuracy and deletion

Reliable weekly reports need historical task lifecycle facts, including creation, completion, reopening, edits relevant to report metrics, and deletion. The system must preserve enough information to compute the completed week's metrics even when a task changes or is deleted before report generation. Finalized report metrics must remain stable after later changes. M2 engineering review will choose the persistence strategy and define how lifecycle data is captured consistently with task writes.

Account deletion must address the auth identity, profile, owned academic data, task lifecycle data, reports, and delivery records. The deletion design must also define how pending sends are canceled and how provider or backup copies are handled. See [Security](SECURITY.md).
