-- Run in a disposable local database after applying all migrations.
-- Every fixture is fictional and the whole suite rolls back.
begin;

create function pg_temp.expect(statement text, expected_state text)
returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected SQLSTATE %, statement succeeded: %', expected_state, statement;
exception when others then
  if sqlstate <> expected_state then raise; end if;
end;
$$;
create function pg_temp.kl(value text) returns timestamptz language sql as $$
  select value::timestamp at time zone 'Asia/Kuala_Lumpur'
$$;
-- Appends one scripted history row. Times are Kuala Lumpur local times.
create function pg_temp.hist(
  task text, owner text, rev integer, at text, kind text, prev text, status text,
  due text, completed text, deleted text, subject text
) returns void language sql as $$
  insert into public.task_history (
    owner_id, task_id, revision, occurred_at, event_kind, previous_status, status, priority,
    due_at, completed_at, deleted_at, subject_id_at_event
  ) values (
    owner::uuid, task::uuid, rev, pg_temp.kl(at), kind, prev, status, 2,
    pg_temp.kl(due), pg_temp.kl(completed), pg_temp.kl(deleted), subject::uuid
  );
$$;

-- Accounts A and B, created before the scripted period.
insert into auth.users (id, email) values
  ('0d4e0000-0000-4000-8000-000000000001', 'reports-a@example.com'),
  ('0d4e0000-0000-4000-8000-000000000002', 'reports-b@example.com');
update public.profiles set created_at = '2026-10-01 00:00+00'
  where user_id in ('0d4e0000-0000-4000-8000-000000000001', '0d4e0000-0000-4000-8000-000000000002');
insert into public.subjects (id, owner_id, name) values
  ('0d4e0000-0000-4000-8000-000000000011', '0d4e0000-0000-4000-8000-000000000001', 'Report subject A');

-- Scripted history for the Kuala Lumpur week of Monday 2026-11-02 to Monday
-- 2026-11-09 00:00. Task rows hold the final state; triggers are disabled only
-- while the fixtures are written so history times can be chosen exactly.
alter table public.tasks disable trigger user;
insert into public.tasks (id, owner_id, subject_id, title, status, due_at, completed_at, deleted_at, revision) values
  ('0d4e0000-0000-4000-8000-000000000101', '0d4e0000-0000-4000-8000-000000000001', null, 'T1 reopened', 'pending', pg_temp.kl('2026-11-04 10:00'), null, null, 3),
  ('0d4e0000-0000-4000-8000-000000000102', '0d4e0000-0000-4000-8000-000000000001', null, 'T2 repeated', 'completed', pg_temp.kl('2026-11-06 12:00'), pg_temp.kl('2026-11-05 10:00'), null, 4),
  ('0d4e0000-0000-4000-8000-000000000103', '0d4e0000-0000-4000-8000-000000000001', null, null, 'completed', pg_temp.kl('2026-11-04 12:00'), pg_temp.kl('2026-11-04 08:00'), pg_temp.kl('2026-11-06 09:00'), 3),
  ('0d4e0000-0000-4000-8000-000000000104', '0d4e0000-0000-4000-8000-000000000001', null, null, 'pending', pg_temp.kl('2026-11-03 12:00'), null, pg_temp.kl('2026-11-04 09:00'), 2),
  ('0d4e0000-0000-4000-8000-000000000105', '0d4e0000-0000-4000-8000-000000000001', null, 'T5 early', 'completed', pg_temp.kl('2026-11-07 12:00'), pg_temp.kl('2026-10-25 10:00'), null, 2),
  ('0d4e0000-0000-4000-8000-000000000106', '0d4e0000-0000-4000-8000-000000000001', '0d4e0000-0000-4000-8000-000000000011', 'T6 late', 'completed', pg_temp.kl('2026-11-03 09:00'), pg_temp.kl('2026-11-04 10:00'), null, 2),
  ('0d4e0000-0000-4000-8000-000000000107', '0d4e0000-0000-4000-8000-000000000001', null, 'T7 extended', 'completed', pg_temp.kl('2026-11-05 12:00'), pg_temp.kl('2026-11-04 10:00'), null, 3),
  ('0d4e0000-0000-4000-8000-000000000108', '0d4e0000-0000-4000-8000-000000000001', null, 'T8 shortened', 'completed', pg_temp.kl('2026-11-04 10:00'), pg_temp.kl('2026-11-04 12:00'), null, 3),
  ('0d4e0000-0000-4000-8000-000000000109', '0d4e0000-0000-4000-8000-000000000001', null, 'T9 moved out', 'pending', pg_temp.kl('2026-11-12 12:00'), null, null, 2),
  ('0d4e0000-0000-4000-8000-000000000110', '0d4e0000-0000-4000-8000-000000000001', null, 'T10 moved in', 'pending', pg_temp.kl('2026-11-06 12:00'), null, null, 2),
  ('0d4e0000-0000-4000-8000-000000000111', '0d4e0000-0000-4000-8000-000000000001', null, 'T11 overdue', 'pending', pg_temp.kl('2026-10-28 12:00'), null, null, 1),
  ('0d4e0000-0000-4000-8000-000000000112', '0d4e0000-0000-4000-8000-000000000001', null, 'T12 undated', 'completed', null, pg_temp.kl('2026-11-06 15:00'), null, 2),
  ('0d4e0000-0000-4000-8000-000000000113', '0d4e0000-0000-4000-8000-000000000001', null, 'T13 after cutoff', 'completed', pg_temp.kl('2026-11-04 12:00'), pg_temp.kl('2026-11-09 10:00'), null, 2),
  ('0d4e0000-0000-4000-8000-000000000114', '0d4e0000-0000-4000-8000-000000000001', null, 'T14 created later', 'pending', pg_temp.kl('2026-11-05 12:00'), null, null, 1),
  ('0d4e0000-0000-4000-8000-000000000116', '0d4e0000-0000-4000-8000-000000000001', null, 'T16 removed subject', 'completed', null, pg_temp.kl('2026-11-02 09:00'), null, 2),
  ('0d4e0000-0000-4000-8000-000000000201', '0d4e0000-0000-4000-8000-000000000002', null, 'B1 other account', 'completed', pg_temp.kl('2026-11-04 12:00'), pg_temp.kl('2026-11-03 09:00'), null, 2);
-- Check the deferred same-owner keys before re-enabling triggers.
set constraints all immediate;
alter table public.tasks enable trigger user;

do $$
declare
  a constant text := '0d4e0000-0000-4000-8000-000000000001';
  sa constant text := '0d4e0000-0000-4000-8000-000000000011';
  sr constant text := '0d4e0000-0000-4000-8000-000000000019';
  t text := '0d4e0000-0000-4000-8000-0000000001';
begin
  -- T1: completed, then reopened before the cutoff.
  perform pg_temp.hist(t || '01', a, 1, '2026-10-20 09:00', 'created', null, 'pending', '2026-11-04 10:00', null, null, null);
  perform pg_temp.hist(t || '01', a, 2, '2026-11-03 09:00', 'status_changed', 'pending', 'completed', '2026-11-04 10:00', '2026-11-03 09:00', null, null);
  perform pg_temp.hist(t || '01', a, 3, '2026-11-05 09:00', 'status_changed', 'completed', 'pending', '2026-11-04 10:00', null, null, null);
  -- T2: completed, reopened and completed again.
  perform pg_temp.hist(t || '02', a, 1, '2026-10-20 09:00', 'created', null, 'pending', '2026-11-06 12:00', null, null, null);
  perform pg_temp.hist(t || '02', a, 2, '2026-11-03 09:00', 'status_changed', 'pending', 'completed', '2026-11-06 12:00', '2026-11-03 09:00', null, null);
  perform pg_temp.hist(t || '02', a, 3, '2026-11-04 09:00', 'status_changed', 'completed', 'pending', '2026-11-06 12:00', null, null, null);
  perform pg_temp.hist(t || '02', a, 4, '2026-11-05 10:00', 'status_changed', 'pending', 'completed', '2026-11-06 12:00', '2026-11-05 10:00', null, null);
  -- T3: completed on time with a subject, then removed.
  perform pg_temp.hist(t || '03', a, 1, '2026-10-20 09:00', 'created', null, 'pending', '2026-11-04 12:00', null, null, sa);
  perform pg_temp.hist(t || '03', a, 2, '2026-11-04 08:00', 'status_changed', 'pending', 'completed', '2026-11-04 12:00', '2026-11-04 08:00', null, sa);
  perform pg_temp.hist(t || '03', a, 3, '2026-11-06 09:00', 'removed', 'completed', 'completed', '2026-11-04 12:00', '2026-11-04 08:00', '2026-11-06 09:00', null);
  -- T4: cancelled by removal while incomplete.
  perform pg_temp.hist(t || '04', a, 1, '2026-10-20 09:00', 'created', null, 'pending', '2026-11-03 12:00', null, null, null);
  perform pg_temp.hist(t || '04', a, 2, '2026-11-04 09:00', 'removed', 'pending', 'pending', '2026-11-03 12:00', null, '2026-11-04 09:00', null);
  -- T5: completed early in an earlier period.
  perform pg_temp.hist(t || '05', a, 1, '2026-10-20 09:00', 'created', null, 'pending', '2026-11-07 12:00', null, null, null);
  perform pg_temp.hist(t || '05', a, 2, '2026-10-25 10:00', 'status_changed', 'pending', 'completed', '2026-11-07 12:00', '2026-10-25 10:00', null, null);
  -- T6: completed late with a subject.
  perform pg_temp.hist(t || '06', a, 1, '2026-10-20 09:00', 'created', null, 'pending', '2026-11-03 09:00', null, null, sa);
  perform pg_temp.hist(t || '06', a, 2, '2026-11-04 10:00', 'status_changed', 'pending', 'completed', '2026-11-03 09:00', '2026-11-04 10:00', null, sa);
  -- T7: completed late, then the deadline was extended past the completion.
  perform pg_temp.hist(t || '07', a, 1, '2026-10-20 09:00', 'created', null, 'pending', '2026-11-03 09:00', null, null, null);
  perform pg_temp.hist(t || '07', a, 2, '2026-11-04 10:00', 'status_changed', 'pending', 'completed', '2026-11-03 09:00', '2026-11-04 10:00', null, null);
  perform pg_temp.hist(t || '07', a, 3, '2026-11-04 11:00', 'edited', 'completed', 'completed', '2026-11-05 12:00', '2026-11-04 10:00', null, null);
  -- T8: completed on time, then the deadline was shortened before the completion.
  perform pg_temp.hist(t || '08', a, 1, '2026-10-20 09:00', 'created', null, 'pending', '2026-11-07 12:00', null, null, null);
  perform pg_temp.hist(t || '08', a, 2, '2026-11-04 12:00', 'status_changed', 'pending', 'completed', '2026-11-07 12:00', '2026-11-04 12:00', null, null);
  perform pg_temp.hist(t || '08', a, 3, '2026-11-04 13:00', 'edited', 'completed', 'completed', '2026-11-04 10:00', '2026-11-04 12:00', null, null);
  -- T9: deadline moved out of the period; T10: moved into it.
  perform pg_temp.hist(t || '09', a, 1, '2026-10-20 09:00', 'created', null, 'pending', '2026-11-05 12:00', null, null, null);
  perform pg_temp.hist(t || '09', a, 2, '2026-11-03 09:00', 'edited', 'pending', 'pending', '2026-11-12 12:00', null, null, null);
  perform pg_temp.hist(t || '10', a, 1, '2026-10-20 09:00', 'created', null, 'pending', '2026-11-20 12:00', null, null, null);
  perform pg_temp.hist(t || '10', a, 2, '2026-11-03 09:00', 'edited', 'pending', 'pending', '2026-11-06 12:00', null, null, null);
  -- T11: overdue from an earlier period.
  perform pg_temp.hist(t || '11', a, 1, '2026-10-20 09:00', 'created', null, 'pending', '2026-10-28 12:00', null, null, null);
  -- T12: completed without a deadline.
  perform pg_temp.hist(t || '12', a, 1, '2026-10-20 09:00', 'created', null, 'pending', null, null, null, null);
  perform pg_temp.hist(t || '12', a, 2, '2026-11-06 15:00', 'status_changed', 'pending', 'completed', null, '2026-11-06 15:00', null, null);
  -- T13: completed only after the cutoff.
  perform pg_temp.hist(t || '13', a, 1, '2026-10-20 09:00', 'created', null, 'pending', '2026-11-04 12:00', null, null, null);
  perform pg_temp.hist(t || '13', a, 2, '2026-11-09 10:00', 'status_changed', 'pending', 'completed', '2026-11-04 12:00', '2026-11-09 10:00', null, null);
  -- T14: created after the cutoff with a deadline inside the period.
  perform pg_temp.hist(t || '14', a, 1, '2026-11-09 10:00', 'created', null, 'pending', '2026-11-05 12:00', null, null, null);
  -- T16: completed while attached to a subject that no longer exists.
  perform pg_temp.hist(t || '16', a, 1, '2026-10-20 09:00', 'created', null, 'pending', null, null, null, sr);
  perform pg_temp.hist(t || '16', a, 2, '2026-11-02 09:00', 'status_changed', 'pending', 'completed', null, '2026-11-02 09:00', null, sr);
  -- B1: another account's completion in the same period.
  perform pg_temp.hist('0d4e0000-0000-4000-8000-000000000201', '0d4e0000-0000-4000-8000-000000000002', 1, '2026-10-20 09:00', 'created', null, 'pending', '2026-11-04 12:00', null, null, null);
  perform pg_temp.hist('0d4e0000-0000-4000-8000-000000000201', '0d4e0000-0000-4000-8000-000000000002', 2, '2026-11-03 09:00', 'status_changed', 'pending', 'completed', '2026-11-04 12:00', '2026-11-03 09:00', null, null);
end $$;

-- Catalog: RLS, grants and restricted functions.
do $$ begin
  assert (select relrowsecurity from pg_class where oid = 'public.weekly_reports'::regclass);
  assert not has_table_privilege('anon', 'public.weekly_reports', 'select');
  assert has_table_privilege('authenticated', 'public.weekly_reports', 'select');
  assert not has_table_privilege('authenticated', 'public.weekly_reports', 'insert');
  assert not has_table_privilege('authenticated', 'public.weekly_reports', 'update');
  assert not has_table_privilege('authenticated', 'public.weekly_reports', 'delete');
  assert has_function_privilege('authenticated', 'public.get_my_report(timestamptz)', 'execute');
  assert not has_function_privilege('anon', 'public.get_my_report(timestamptz)', 'execute');
  assert not has_function_privilege('authenticated', 'unitools_private.period_metrics(uuid,timestamptz,timestamptz,timestamptz,text)', 'execute');
  assert not has_function_privilege('authenticated', 'unitools_private.reporting_period(uuid,timestamptz)', 'execute');
  assert not has_function_privilege('authenticated', 'unitools_private.local_day_start(date,text)', 'execute');
  assert not has_function_privilege('authenticated', 'unitools_private.stamp_task_insert()', 'execute');
end $$;

set local role anon;
select pg_temp.expect('select * from public.weekly_reports', '42501');
select pg_temp.expect($s$select public.get_my_report(now())$s$, '42501');
select pg_temp.expect($s$select * from public.list_my_reports()$s$, '42501');
reset role;

-- Finalize A's week of 2026-11-02 and check every metric.
set local role authenticated;
select set_config('request.jwt.claim.sub', '0d4e0000-0000-4000-8000-000000000001', true);
do $$
declare
  report jsonb := public.get_my_report(pg_temp.kl('2026-11-05 12:00'));
  m jsonb := report->'metrics';
begin
  assert report->>'status' = 'final', report::text;
  assert (report->>'period_start')::timestamptz = pg_temp.kl('2026-11-02 00:00');
  assert (report->>'period_end')::timestamptz = pg_temp.kl('2026-11-09 00:00');
  assert report->>'reporting_timezone' = 'Asia/Kuala_Lumpur';
  assert report->>'local_start_date' = '2026-11-02' and report->>'local_end_date' = '2026-11-08';
  assert (m->>'completed_activity')::int = 8, m::text;
  assert (m->>'due')::int = 9, m::text;
  assert (m->>'due_completed')::int = 6, m::text;
  assert (m->>'due_on_time')::int = 3, m::text;
  assert (m->>'completion_rate')::numeric = 0.6667, m::text;
  assert (m->>'on_time_rate')::numeric = 0.3333, m::text;
  assert (m->>'overdue_at_cutoff')::int = 4, m::text;
  assert (select array_agg((d->>'completed')::int order by d->>'date') from jsonb_array_elements(m->'daily_activity') d)
    = array[1, 1, 4, 1, 1, 0, 0], m->>'daily_activity';
  assert (select array_agg(d->>'date' order by d->>'date') from jsonb_array_elements(m->'daily_activity') d)
    = array['2026-11-02','2026-11-03','2026-11-04','2026-11-05','2026-11-06','2026-11-07','2026-11-08'];
  -- Subject activity: attribution at each task's latest completion.
  assert (select (g->>'completed')::int from jsonb_array_elements(m->'subject_activity') g
    where g->>'subject' = 'available' and g->>'name' = 'Report subject A') = 2, m->>'subject_activity';
  assert (select (g->>'completed')::int from jsonb_array_elements(m->'subject_activity') g
    where g->>'subject' = 'unavailable' and g->>'name' is null
      and g->>'subject_id' = '0d4e0000-0000-4000-8000-000000000019') = 1;
  assert (select (g->>'completed')::int from jsonb_array_elements(m->'subject_activity') g
    where g->>'subject' = 'none') = 5;
  -- Subject due progress: attribution at the cutoff, before removal for removed tasks.
  assert (select g->>'due' || '/' || (g->>'completed') || '/' || (g->>'on_time')
    from jsonb_array_elements(m->'subject_due_progress') g where g->>'name' = 'Report subject A') = '2/2/1';
  assert (select g->>'due' || '/' || (g->>'completed') || '/' || (g->>'on_time')
    from jsonb_array_elements(m->'subject_due_progress') g where g->>'subject' = 'none') = '7/4/2';
  assert (select count(*) from public.weekly_reports) = 1;
  -- Requesting any instant in the period returns the same stored snapshot.
  assert public.get_my_report(pg_temp.kl('2026-11-02 00:00')) = report;
  assert public.get_my_report(pg_temp.kl('2026-11-08 23:59:59')) = report;
  assert (select count(*) from public.list_my_reports()) = 1;
end $$;

-- Invalid, infinite, future and pre-account requests; bounded pagination.
select pg_temp.expect($s$select public.get_my_report(null)$s$, '22023');
select pg_temp.expect($s$select public.get_my_report('infinity')$s$, '22023');
select pg_temp.expect($s$select public.get_my_report('-infinity')$s$, '22023');
select pg_temp.expect($s$select public.get_my_report(clock_timestamp() + interval '30 days')$s$, '22023');
select pg_temp.expect($s$select public.get_my_report('2026-09-15 00:00+00')$s$, '22023');
select pg_temp.expect($s$select * from public.list_my_reports(null, 0)$s$, '22023');
select pg_temp.expect($s$select * from public.list_my_reports(null, 53)$s$, '22023');
select pg_temp.expect($s$select * from public.list_my_reports('infinity', 5)$s$, '22023');
-- Clients cannot write snapshots or call internal functions.
select pg_temp.expect($s$insert into public.weekly_reports (owner_id, period_start, period_end, reporting_timezone,
  local_start_date, local_end_date, metrics, metrics_version) values (auth.uid(), now(), now() + interval '1 day',
  'UTC', current_date, current_date, '{}', 1)$s$, '42501');
select pg_temp.expect($s$update public.weekly_reports set metrics = '{}'$s$, '42501');
select pg_temp.expect($s$delete from public.weekly_reports$s$, '42501');
select pg_temp.expect($s$select unitools_private.period_metrics(auth.uid(), now(), now(), now(), 'UTC')$s$, '42501');
reset role;
select set_config('request.jwt.claim.sub', '', true);

-- Snapshot immutability: later history, subject renames and privileged updates
-- do not change a finalized report.
update public.subjects set name = 'Renamed subject A' where id = '0d4e0000-0000-4000-8000-000000000011';
select pg_temp.hist('0d4e0000-0000-4000-8000-000000000101', '0d4e0000-0000-4000-8000-000000000001', 4,
  '2026-11-10 09:00', 'status_changed', 'pending', 'completed', '2026-11-04 10:00', '2026-11-10 09:00', null, null);
select pg_temp.expect($s$update public.weekly_reports set metrics_version = 2$s$, '42501');
set local role authenticated;
select set_config('request.jwt.claim.sub', '0d4e0000-0000-4000-8000-000000000001', true);
do $$
declare
  report jsonb := public.get_my_report(pg_temp.kl('2026-11-05 12:00'));
begin
  assert (report->'metrics'->>'due_completed')::int = 6;
  assert exists (select 1 from jsonb_array_elements(report->'metrics'->'subject_activity') g
    where g->>'name' = 'Report subject A');
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', true);
do $$
declare
  fresh jsonb := unitools_private.period_metrics('0d4e0000-0000-4000-8000-000000000001',
    pg_temp.kl('2026-11-02 00:00'), pg_temp.kl('2026-11-09 00:00'), pg_temp.kl('2026-11-09 00:00'), 'Asia/Kuala_Lumpur');
  stored jsonb := (select metrics from public.weekly_reports where owner_id = '0d4e0000-0000-4000-8000-000000000001');
begin
  -- Recomputing at the same cutoff reproduces every count; only the frozen
  -- subject name differs because the live name changed.
  assert fresh - 'subject_activity' - 'subject_due_progress' = stored - 'subject_activity' - 'subject_due_progress';
  assert exists (select 1 from jsonb_array_elements(fresh->'subject_activity') g where g->>'name' = 'Renamed subject A');
end $$;

-- The current period is provisional, unstored, uses the current instant for
-- state and the full period for deadlines, and counts future deadlines.
create temporary table current_period as
  select * from unitools_private.reporting_period('0d4e0000-0000-4000-8000-000000000001', clock_timestamp());
grant select on current_period to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub', '0d4e0000-0000-4000-8000-000000000001', true);
insert into public.tasks (title, due_at)
  select 'Current future deadline', least(period_end - interval '1 second', clock_timestamp() + interval '1 hour')
  from current_period;
do $$
declare
  report jsonb := public.get_my_report(clock_timestamp());
  m jsonb := report->'metrics';
  task uuid := (select id from public.tasks where title = 'Current future deadline');
begin
  assert report->>'status' = 'provisional', report::text;
  assert report->>'finalized_at' is null and report->>'cutoff' is not null;
  assert (m->>'due')::int = 1 and (m->>'due_completed')::int = 0, m::text;
  assert (m->>'completion_rate')::numeric = 0 and (m->>'on_time_rate')::numeric = 0;
  -- At the current instant T9, T10, T11 and T14 are incomplete with past
  -- deadlines. T1 was completed again on 2026-11-10 in the immutability step.
  assert (m->>'overdue_at_cutoff')::int = 4, m::text;
  assert not exists (select 1 from public.weekly_reports r
    where r.period_start = (report->>'period_start')::timestamptz);
  perform public.transition_task(task, 1, 'completed');
  m := public.get_my_report(clock_timestamp())->'metrics';
  assert (m->>'completed_activity')::int = 1 and (m->>'due_completed')::int = 1, m::text;
  assert (m->>'completion_rate')::numeric = 1 and (m->>'on_time_rate')::numeric = 1, m::text;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', true);

-- Live task timestamps are assigned post-lock and revisions follow time.
do $$ begin
  -- now() is this transaction's start; a clock-based stamp is later.
  assert (select created_at > now() from public.tasks where title = 'Current future deadline');
  assert (select h.occurred_at = t.created_at from public.task_history h join public.tasks t on t.id = h.task_id
    where t.title = 'Current future deadline' and h.revision = 1);
  assert not exists (
    select 1 from public.task_history a join public.task_history b
      on a.task_id = b.task_id and b.revision = a.revision + 1
    where b.occurred_at <= a.occurred_at and a.owner_id::text not like '0d4e0000-%'
  );
  assert not exists (
    select 1 from public.task_history a join public.task_history b
      on a.task_id = b.task_id and b.revision = a.revision + 1
    join public.tasks t on t.id = a.task_id
    where t.title = 'Current future deadline' and b.occurred_at <= a.occurred_at
  );
end $$;

-- Cross-account isolation.
set local role authenticated;
select set_config('request.jwt.claim.sub', '0d4e0000-0000-4000-8000-000000000002', true);
do $$
declare
  report jsonb := public.get_my_report(pg_temp.kl('2026-11-05 12:00'));
begin
  assert (report->'metrics'->>'completed_activity')::int = 1, report::text;
  assert (report->'metrics'->>'due')::int = 1;
  assert (select count(*) from public.weekly_reports) = 1;
  assert (select count(*) from public.list_my_reports()) = 1;
  assert not exists (select 1 from public.weekly_reports
    where owner_id = '0d4e0000-0000-4000-8000-000000000001');
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', true);

-- Timezone scheduling never changes a finalized period: a new schedule entry
-- takes effect after every finalized period end.
set local role authenticated;
select set_config('request.jwt.claim.sub', '0d4e0000-0000-4000-8000-000000000001', true);
select public.set_profile_timezone('Europe/London');
reset role;
select set_config('request.jwt.claim.sub', '', true);
do $$
declare
  period record;
begin
  assert (select min((e->>'effective_at')::timestamptz) from public.profiles p
      cross join lateral jsonb_array_elements(p.reporting_timezone_schedule) e
      where p.user_id = '0d4e0000-0000-4000-8000-000000000001' and isfinite((e->>'effective_at')::timestamptz))
    > (select max(period_end) from public.weekly_reports where owner_id = '0d4e0000-0000-4000-8000-000000000001');
  select * into period from unitools_private.reporting_period('0d4e0000-0000-4000-8000-000000000001', pg_temp.kl('2026-11-05 12:00'));
  assert period.period_start = pg_temp.kl('2026-11-02 00:00') and period.period_end = pg_temp.kl('2026-11-09 00:00');
end $$;

-- Reporting periods across timezone changes and daylight saving.
insert into auth.users (id, email) values
  ('0d4e0000-0000-4000-8000-0000000000c1', 'periods-c@example.com'),
  ('0d4e0000-0000-4000-8000-0000000000d1', 'periods-d@example.com'),
  ('0d4e0000-0000-4000-8000-0000000000e1', 'periods-e@example.com'),
  ('0d4e0000-0000-4000-8000-0000000000f1', 'periods-f@example.com'),
  ('0d4e0000-0000-4000-8000-0000000000a1', 'periods-g@example.com');
update public.profiles set reporting_timezone_schedule =
  '[{"timezone":"Asia/Kuala_Lumpur","effective_at":"-infinity"},{"timezone":"Europe/London","effective_at":"2026-11-08T16:00:00Z"},{"timezone":"Asia/Tokyo","effective_at":"2026-11-09T00:00:00Z"}]'
  where user_id = '0d4e0000-0000-4000-8000-0000000000c1';
update public.profiles set reporting_timezone_schedule =
  '[{"timezone":"Asia/Kuala_Lumpur","effective_at":"-infinity"},{"timezone":"Europe/London","effective_at":"2026-11-08T16:00:00Z"}]'
  where user_id = '0d4e0000-0000-4000-8000-0000000000d1';
update public.profiles set reporting_timezone_schedule =
  '[{"timezone":"Europe/London","effective_at":"-infinity"},{"timezone":"Asia/Kuala_Lumpur","effective_at":"2026-11-09T00:00:00Z"}]'
  where user_id = '0d4e0000-0000-4000-8000-0000000000e1';
update public.profiles set reporting_timezone_schedule =
  '[{"timezone":"America/New_York","effective_at":"-infinity"}]'
  where user_id = '0d4e0000-0000-4000-8000-0000000000f1';
update public.profiles set reporting_timezone_schedule =
  '[{"timezone":"America/Havana","effective_at":"-infinity"}]'
  where user_id = '0d4e0000-0000-4000-8000-0000000000a1';

create function pg_temp.period(owner text, at timestamptz) returns text language sql as $$
  select to_char(p.period_start at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || '|' ||
    to_char(p.period_end at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || '|' || p.reporting_timezone || '|' ||
    round(extract(epoch from p.period_end - p.period_start) / 3600)::integer::text
  from unitools_private.reporting_period(owner::uuid, at) p
$$;
do $$
declare
  c constant text := '0d4e0000-0000-4000-8000-0000000000c1';
  boundary timestamptz;
  period record;
  steps integer := 0;
  buckets jsonb;
begin
  -- Daylight-saving parity with the application's localDayStart.
  assert unitools_private.local_day_start('2026-12-14', 'Asia/Kuala_Lumpur') = '2026-12-13 16:00+00';
  assert unitools_private.local_day_start('2026-03-08', 'America/Havana') = '2026-03-08 05:00+00';
  assert unitools_private.local_day_start('2026-11-01', 'America/Havana') = '2026-11-01 04:00+00';

  -- Consecutive changes: a regular week, an 8-hour transition period cut short
  -- by the next change, a 159-hour transition period, then regular weeks.
  assert pg_temp.period(c, '2026-11-05 00:00+00') = '2026-11-01 16:00|2026-11-08 16:00|Asia/Kuala_Lumpur|168', pg_temp.period(c, '2026-11-05 00:00+00');
  assert pg_temp.period(c, '2026-11-08 20:00+00') = '2026-11-08 16:00|2026-11-09 00:00|Europe/London|8', pg_temp.period(c, '2026-11-08 20:00+00');
  assert pg_temp.period(c, '2026-11-10 00:00+00') = '2026-11-09 00:00|2026-11-15 15:00|Asia/Tokyo|159', pg_temp.period(c, '2026-11-10 00:00+00');
  assert pg_temp.period(c, '2026-11-20 00:00+00') = '2026-11-15 15:00|2026-11-22 15:00|Asia/Tokyo|168';
  -- Single changes merge short leftovers: 176 and 160 hours.
  assert pg_temp.period('0d4e0000-0000-4000-8000-0000000000d1', '2026-11-10 00:00+00') = '2026-11-08 16:00|2026-11-16 00:00|Europe/London|176';
  assert pg_temp.period('0d4e0000-0000-4000-8000-0000000000e1', '2026-11-10 00:00+00') = '2026-11-09 00:00|2026-11-15 16:00|Asia/Kuala_Lumpur|160';
  -- Daylight-saving weeks.
  assert pg_temp.period('0d4e0000-0000-4000-8000-0000000000f1', '2026-03-05 00:00+00') like '%|America/New_York|167';
  assert pg_temp.period('0d4e0000-0000-4000-8000-0000000000f1', '2026-10-28 00:00+00') like '%|America/New_York|169';
  assert pg_temp.period('0d4e0000-0000-4000-8000-0000000000a1', '2026-03-08 17:00+00') = '2026-03-02 05:00|2026-03-09 04:00|America/Havana|167';

  -- Partial first day and irregular bucket counts.
  buckets := unitools_private.period_metrics('0d4e0000-0000-4000-8000-0000000000d1',
    '2026-11-08 16:00+00', '2026-11-16 00:00+00', '2026-11-16 00:00+00', 'Europe/London')->'daily_activity';
  assert jsonb_array_length(buckets) = 8, buckets::text;
  assert buckets->0->>'date' = '2026-11-08';
  assert (buckets->0->>'ends_at')::timestamptz - (buckets->0->>'starts_at')::timestamptz = interval '8 hours';
  buckets := unitools_private.period_metrics(c::uuid, '2026-11-08 16:00+00', '2026-11-09 00:00+00',
    '2026-11-09 00:00+00', 'Europe/London')->'daily_activity';
  assert jsonb_array_length(buckets) = 1 and buckets->0->>'date' = '2026-11-08';
  buckets := unitools_private.period_metrics('0d4e0000-0000-4000-8000-0000000000a1',
    '2026-03-02 05:00+00', '2026-03-09 04:00+00', '2026-03-09 04:00+00', 'America/Havana')->'daily_activity';
  assert jsonb_array_length(buckets) = 7;
  assert (select (d->>'ends_at')::timestamptz - (d->>'starts_at')::timestamptz
    from jsonb_array_elements(buckets) d where d->>'date' = '2026-03-08') = interval '23 hours';
  -- Empty period: every rate is null.
  assert unitools_private.period_metrics(c::uuid, '2026-06-01 00:00+00', '2026-06-08 00:00+00',
    '2026-06-08 00:00+00', 'Asia/Kuala_Lumpur') @> '{"completion_rate": null, "on_time_rate": null, "completed_activity": 0, "due": 0}';

  -- Contiguity: walking a year of periods through both changes leaves no gap or overlap.
  boundary := (select p.period_start from unitools_private.reporting_period(c::uuid, '2026-06-01 00:00+00') p);
  while boundary < '2027-06-01 00:00+00' loop
    select * into period from unitools_private.reporting_period(c::uuid, boundary);
    assert period.period_start = boundary, format('gap at %s', boundary);
    assert period.period_end > period.period_start;
    select * into period from unitools_private.reporting_period(c::uuid, period.period_end - interval '1 microsecond');
    assert period.period_start = boundary, format('overlap before %s', boundary);
    boundary := period.period_end;
    steps := steps + 1;
  end loop;
  assert steps between 51 and 54, steps::text;
end $$;

-- Repeated scheduling in one week keeps only the latest pending change.
set local role authenticated;
select set_config('request.jwt.claim.sub', '0d4e0000-0000-4000-8000-0000000000f1', true);
select public.set_profile_timezone('Europe/London');
select public.set_profile_timezone('Asia/Tokyo');
reset role;
do $$ begin
  assert (select jsonb_array_length(reporting_timezone_schedule) = 2
    and reporting_timezone_schedule->1->>'timezone' = 'Asia/Tokyo'
    from public.profiles where user_id = '0d4e0000-0000-4000-8000-0000000000f1');
end $$;
set local role authenticated;
select public.set_profile_timezone('America/New_York');
reset role;
select set_config('request.jwt.claim.sub', '', true);
do $$ begin
  assert (select jsonb_array_length(reporting_timezone_schedule) = 1
    from public.profiles where user_id = '0d4e0000-0000-4000-8000-0000000000f1');
end $$;

-- Deactivated profiles cannot read or generate reports.
update public.profiles set deletion_requested_at = now()
  where user_id = '0d4e0000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub', '0d4e0000-0000-4000-8000-000000000002', true);
do $$ begin
  assert not exists (select 1 from public.weekly_reports);
  perform pg_temp.expect($s$select public.get_my_report(now() - interval '60 days')$s$, '42501');
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', true);

-- Account deletion cascades reports.
set constraints all deferred;
delete from auth.users where id = '0d4e0000-0000-4000-8000-000000000001';
set constraints all immediate;
do $$ begin
  assert not exists (select 1 from public.weekly_reports where owner_id = '0d4e0000-0000-4000-8000-000000000001');
  assert exists (select 1 from public.weekly_reports where owner_id = '0d4e0000-0000-4000-8000-000000000002');
end $$;
rollback;
