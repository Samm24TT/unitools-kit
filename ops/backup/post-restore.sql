-- AnyWeek recovery runbook, step after any restore: end all restored sign-ins.
-- A restore brings back sessions, refresh tokens and pending invitation and
-- recovery tokens. A refresh token is checked against this database, so a
-- restored one could sign someone in again. Everyone signs in again instead,
-- and pending invitations or resets are requested again.
-- Run as postgres, in one transaction, before the project is used.
delete from auth.refresh_tokens;
delete from auth.sessions;
delete from auth.one_time_tokens;
delete from auth.flow_state;
-- Next, by hand: delete again every account whose deletion was requested after
-- the backup was taken (the requests are in the AnyWeek inbox), in the
-- Dashboard under Authentication, Users, then confirm with read-only counts.
