# Product requirements

AnyWeek is an English-language productivity web app for INTI university students. Its repository keeps the earlier name, `unitools-kit`. The target is a private beta with 5–10 students aged 18 or over, which starts once the [remaining checks](DEPLOYMENT.md#3-before-the-first-invitation) are complete. The beta is free to students and the monthly operating budget is capped at RM 30. The source repository is approved for public visibility. Application registration is invite-only, and production student data is private and access-controlled.

## MVP acceptance criteria

The viewport widths below are proposed verification targets for engineering review.

| Capability | Acceptance criteria |
| --- | --- |
| Invite-only authentication | An operator can invite a student manually through Supabase. The invited student can set a password, sign in with email and password, sign out, and recover access by email. Uninvited visitors cannot self-register or access protected data. |
| Dashboard | Given tasks with deadlines today, in the upcoming window, and in the past, the dashboard shows the matching records in today's tasks, upcoming deadlines, and overdue tasks. Completed tasks are excluded from overdue counts. Today's planner events appear as now, next, later or finished, with the next class emphasized. The weekly progress display agrees with the same inputs and week definition used for reports. |
| Tasks | A signed-in student can create, edit, delete, complete, and reopen an owned task. Saved deadlines and priorities are reflected wherever the task is shown. Changing a task preserves the lifecycle information needed to calculate historical reports. |
| Subjects | A student can create, edit, and remove owned academic subjects, and organize tasks by subject. An account cannot assign a task to a subject owned by another account. |
| Weekly planner | A student can navigate weeks and manage owned scheduled events. Task deadlines and scheduled events appear together at their correct local dates and times in the weekly calendar. |
| Historical reports | A student can open a completed week's report in the app. Each report uses Monday 00:00 inclusive through the following Monday 00:00 exclusive in that user's reporting timezone. After a reporting timezone change, one transition period runs from the change to the first Monday 00:00 in the new timezone at least 84 hours later, or to the next change if sooner, so periods never overlap or leave gaps. Later task edits, reopenings, or deletions preserve the historical facts used for the report. |
| Weekly email | A student can enable or disable report emails. The scheduler targets Monday at approximately 8 AM in the student's reporting timezone for the preceding completed period. Students who disable report emails receive none, and repeat processing does not send a second report after a confirmed delivery. |
| Profile and deletion | A student can view and update profile settings and choose a valid IANA timezone. New profiles default to `Asia/Kuala_Lumpur`. After confirmed account deletion completes, the student cannot sign in, access owned data, or receive a scheduled report. Other accounts are unaffected. |
| Responsive interface | At viewport widths of 360 px and 1280 px, a student can sign in, manage tasks, navigate the planner, open reports, and reach settings without page-level horizontal scrolling. Core actions are reachable by keyboard. |

Three of these criteria are not met in the private beta, as the [technical debt](TECHNICAL_DEBT.md) records. Weekly emails are deferred, students cannot change their timezone in the application, and account deletion is done by an operator on request.

## Non-goals

AI features, payments, subscriptions, collaboration, native mobile apps, and advanced academic tools are outside the MVP. Future monetization remains a possibility.

## Details for engineering review

Define the upcoming-deadline window, priority levels, weekly progress metrics, report email preference default, and acceptable delivery tolerance before implementing the corresponding features. The weekly report metrics are defined in [Decisions](DECISIONS.md#m4-01a-weekly-reporting-architecture), and the dashboard's weekly progress must use the same reporting periods when it is implemented. Review subject-removal behavior and reporting behavior when a user changes timezone midweek.
