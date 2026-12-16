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

insert into auth.users (id, email) values
  ('0c3e0000-0000-4000-8000-000000000001', 'planner-a@example.com'),
  ('0c3e0000-0000-4000-8000-000000000002', 'planner-b@example.com');
insert into public.profiles (user_id) select id from auth.users on conflict (user_id) do nothing;
insert into public.subjects (id, owner_id, name) values
  ('0c3e0000-0000-4000-8000-000000000011', '0c3e0000-0000-4000-8000-000000000001', 'Planner subject A'),
  ('0c3e0000-0000-4000-8000-000000000012', '0c3e0000-0000-4000-8000-000000000002', 'Planner subject B'),
  ('0c3e0000-0000-4000-8000-000000000013', '0c3e0000-0000-4000-8000-000000000001', 'Planner spare A');
insert into public.tasks (id, owner_id, subject_id, title) values
  ('0c3e0000-0000-4000-8000-000000000021', '0c3e0000-0000-4000-8000-000000000001',
    '0c3e0000-0000-4000-8000-000000000011', 'Planner task A');
insert into public.planner_events (id, owner_id, subject_id, kind, title, starts_at, ends_at) values
  ('0c3e0000-0000-4000-8000-000000000031', '0c3e0000-0000-4000-8000-000000000001',
    '0c3e0000-0000-4000-8000-000000000011', 'class', 'Event A',
    '2026-12-14 01:00+00', '2026-12-14 03:00+00'),
  ('0c3e0000-0000-4000-8000-000000000032', '0c3e0000-0000-4000-8000-000000000002',
    '0c3e0000-0000-4000-8000-000000000012', 'study', 'Event B',
    '2026-12-14 01:00+00', '2026-12-14 02:00+00');
set constraints all immediate;

-- Catalog: RLS, grants and restricted internal functions.
do $$ begin
  assert (select relrowsecurity from pg_class where oid = 'public.planner_events'::regclass);
  assert not has_table_privilege('anon', 'public.planner_events', 'select');
  assert not has_column_privilege('authenticated', 'public.planner_events', 'owner_id', 'insert');
  assert not has_column_privilege('authenticated', 'public.planner_events', 'revision', 'update');
  assert has_table_privilege('authenticated', 'public.planner_events', 'delete');
  assert not has_function_privilege('authenticated', 'unitools_private.prepare_planner_event()', 'execute');
  assert not has_function_privilege('authenticated', 'unitools_private.lock_planner_owner()', 'execute');
  assert not has_function_privilege('anon', 'unitools_private.lock_planner_owner()', 'execute');
end $$;

set local role anon;
select pg_temp.expect('select * from public.planner_events', '42501');
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at)
  values ('Anonymous', now(), now() + interval '1 hour')$s$, '42501');
select pg_temp.expect('delete from public.planner_events', '42501');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '0c3e0000-0000-4000-8000-000000000001', true);

-- Isolation: only A's event is visible and B's rows cannot be changed.
do $$ begin
  assert (select count(*) = 1 from public.planner_events);
  assert (select kind = 'class' and revision = 1 from public.planner_events);
  update public.planner_events set title = 'Forbidden' where id = '0c3e0000-0000-4000-8000-000000000032';
  assert not found;
  delete from public.planner_events where id = '0c3e0000-0000-4000-8000-000000000032';
  assert not found;
end $$;

-- Managed columns.
select pg_temp.expect($s$update public.planner_events set owner_id = '0c3e0000-0000-4000-8000-000000000002'$s$, '42501');
select pg_temp.expect($s$update public.planner_events set revision = 9$s$, '42501');
select pg_temp.expect($s$update public.planner_events set created_at = now()$s$, '42501');
select pg_temp.expect($s$update public.planner_events set updated_at = now()$s$, '42501');
select pg_temp.expect($s$update public.planner_events set id = gen_random_uuid()$s$, '42501');
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at, owner_id)
  values ('Forbidden', now(), now() + interval '1 hour', auth.uid())$s$, '42501');
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at, revision)
  values ('Forbidden', now(), now() + interval '1 hour', 5)$s$, '42501');

-- Foreign subjects.
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at, subject_id)
  values ('Forbidden', now(), now() + interval '1 hour', '0c3e0000-0000-4000-8000-000000000012')$s$, '23503');
select pg_temp.expect($s$update public.planner_events set subject_id = '0c3e0000-0000-4000-8000-000000000012'$s$, '23503');

-- Field validation.
select pg_temp.expect($s$insert into public.planner_events(kind, title, starts_at, ends_at)
  values ('exam', 'Bad kind', now(), now() + interval '1 hour')$s$, '23514');
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at)
  values ('', now(), now() + interval '1 hour')$s$, '23514');
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at)
  values ('   ', now(), now() + interval '1 hour')$s$, '23514');
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at)
  values (' Leading', now(), now() + interval '1 hour')$s$, '23514');
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at)
  values (E'Trailing\n', now(), now() + interval '1 hour')$s$, '23514');
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at)
  values (repeat('x', 201), now(), now() + interval '1 hour')$s$, '23514');
select pg_temp.expect($s$insert into public.planner_events(title, description, starts_at, ends_at)
  values ('Long note', repeat('x', 4001), now(), now() + interval '1 hour')$s$, '23514');
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at)
  values (null, now(), now() + interval '1 hour')$s$, '23502');
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at)
  values ('No start', null, now())$s$, '23502');

-- Timestamps: ordering, infinity, invalid input and the 168 elapsed hour limit.
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at)
  values ('Zero length', '2026-12-14 01:00+00', '2026-12-14 01:00+00')$s$, '23514');
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at)
  values ('Backwards', '2026-12-14 02:00+00', '2026-12-14 01:00+00')$s$, '23514');
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at)
  values ('Infinite start', '-infinity', '2026-12-14 01:00+00')$s$, '23514');
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at)
  values ('Infinite end', '2026-12-14 01:00+00', 'infinity')$s$, '23514');
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at)
  values ('Too long', '2026-12-14 00:00+00', '2026-12-21 00:00:00.000001+00')$s$, '23514');
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at)
  values ('Impossible date', '2026-02-30 09:00+00', '2026-03-01 09:00+00')$s$, '22008');
select pg_temp.expect($s$update public.planner_events set ends_at = starts_at + interval '168 hours 1 second'$s$, '23514');

-- Owner CRUD and revision advancement.
savepoint owner_crud;
insert into public.planner_events (title, starts_at, ends_at)
  values ('Created by owner', '2026-12-15 00:00+00', timestamptz '2026-12-15 00:00+00' + interval '168 hours');
-- Exactly 168 elapsed hours across a daylight-saving change is accepted.
insert into public.planner_events (title, starts_at, ends_at) values (
  'Across DST', timestamp '2026-03-07 12:00' at time zone 'America/New_York',
  (timestamp '2026-03-07 12:00' at time zone 'America/New_York') + interval '168 hours');
do $$
declare
  e uuid;
  stamp timestamptz;
begin
  select id into e from public.planner_events where title = 'Created by owner';
  assert (select owner_id = auth.uid() and kind = 'other' and revision = 1 and subject_id is null
    and description is null from public.planner_events where id = e);
  -- 168 elapsed hours from 12:00 EST ends at 13:00 EDT local time.
  assert (select ends_at - (timestamp '2026-03-14 12:00' at time zone 'America/New_York') = interval '1 hour'
    from public.planner_events where title = 'Across DST');
  select updated_at into stamp from public.planner_events where id = e;

  update public.planner_events set title = 'Created by owner', kind = 'other' where id = e;
  assert (select revision = 1 and updated_at = stamp from public.planner_events where id = e);

  update public.planner_events set title = 'Renamed' where id = e and revision = 1;
  assert found;
  update public.planner_events set kind = 'study' where id = e and revision = 2;
  assert found;
  update public.planner_events set description = 'Fictional note' where id = e and revision = 3;
  assert found;
  update public.planner_events set starts_at = starts_at + interval '1 hour' where id = e and revision = 4;
  assert found;
  update public.planner_events set ends_at = ends_at - interval '1 hour' where id = e and revision = 5;
  assert found;
  update public.planner_events set subject_id = '0c3e0000-0000-4000-8000-000000000013'
    where id = e and revision = 6;
  assert found;
  assert (select revision = 7 and updated_at > stamp and created_at <= updated_at
    from public.planner_events where id = e);

  update public.planner_events set title = 'Stale' where id = e and revision = 6;
  assert not found;
  delete from public.planner_events where id = e and revision = 6;
  assert not found;
  delete from public.planner_events where id = e and revision = 7;
  assert found;
  assert not exists (select 1 from public.planner_events where id = e);
end $$;
rollback to owner_crud;

-- Overlapping events are allowed.
savepoint overlap;
insert into public.planner_events (title, starts_at, ends_at) values
  ('Overlap one', '2026-12-14 01:30+00', '2026-12-14 02:30+00'),
  ('Overlap two', '2026-12-14 01:30+00', '2026-12-14 02:30+00');
rollback to overlap;

-- A multi-row insert with one invalid row writes nothing.
select pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at) values
  ('Valid row', '2026-12-14 05:00+00', '2026-12-14 06:00+00'),
  ('Invalid row', '2026-12-14 06:00+00', '2026-12-14 05:00+00')$s$, '23514');
do $$ begin
  assert not exists (select 1 from public.planner_events where title = 'Valid row');
end $$;

-- Weekly overlap boundaries for the local week of Monday 2026-12-14 in Kuala Lumpur.
savepoint weekly;
insert into public.planner_events (title, starts_at, ends_at)
select title, week_start + start_offset, week_start + end_offset
from (select timestamp '2026-12-14 00:00' at time zone 'Asia/Kuala_Lumpur' as week_start) w,
  (values
    ('Ends at week start', interval '-2 hours', interval '0'),
    ('Max length ending at start', interval '-168 hours', interval '0'),
    ('Max length into week', interval '-168 hours' + interval '1 second', interval '1 second'),
    ('Inside week', interval '50 hours', interval '52 hours'),
    ('Crosses week end', interval '168 hours' - interval '1 second', interval '169 hours'),
    ('Starts at week end', interval '168 hours', interval '170 hours')
  ) as fixture(title, start_offset, end_offset);
do $$
declare
  week_start constant timestamptz := timestamp '2026-12-14 00:00' at time zone 'Asia/Kuala_Lumpur';
  week_end constant timestamptz := timestamp '2026-12-21 00:00' at time zone 'Asia/Kuala_Lumpur';
  bounded text[];
  naive text[];
begin
  select array_agg(title order by starts_at, id) into bounded from public.planner_events
    where owner_id = auth.uid() and starts_at >= week_start - interval '168 hours'
      and starts_at < week_end and ends_at > week_start;
  select array_agg(title order by starts_at, id) into naive from public.planner_events
    where owner_id = auth.uid() and starts_at < week_end and ends_at > week_start;
  assert bounded = naive;
  assert bounded = array['Max length into week', 'Event A', 'Inside week', 'Crosses week end'],
    format('unexpected weekly result %s', bounded);
end $$;
rollback to weekly;
reset role;
select set_config('request.jwt.claim.sub', '', true);

-- Local weeks are not always 168 hours long.
do $$ begin
  assert (timestamp '2026-03-09 00:00' at time zone 'America/New_York')
    - (timestamp '2026-03-02 00:00' at time zone 'America/New_York') = interval '167 hours';
  assert (timestamp '2026-11-02 00:00' at time zone 'America/New_York')
    - (timestamp '2026-10-26 00:00' at time zone 'America/New_York') = interval '169 hours';
  assert (timestamp '2026-12-21 00:00' at time zone 'Asia/Kuala_Lumpur')
    - (timestamp '2026-12-14 00:00' at time zone 'Asia/Kuala_Lumpur') = interval '168 hours';
end $$;

-- A failure in the subject foreign key action rolls back the whole removal.
alter table public.planner_events add constraint test_require_subject check (subject_id is not null);
set local role authenticated;
select set_config('request.jwt.claim.sub', '0c3e0000-0000-4000-8000-000000000001', true);
select pg_temp.expect($s$select public.remove_subject('0c3e0000-0000-4000-8000-000000000011')$s$, '23514');
do $$ begin
  assert exists (select 1 from public.subjects where id = '0c3e0000-0000-4000-8000-000000000011');
  assert (select subject_id = '0c3e0000-0000-4000-8000-000000000011' and revision = 1
    from public.tasks where id = '0c3e0000-0000-4000-8000-000000000021');
  assert (select subject_id = '0c3e0000-0000-4000-8000-000000000011' and revision = 1
    from public.planner_events where id = '0c3e0000-0000-4000-8000-000000000031');
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', true);
alter table public.planner_events drop constraint test_require_subject;

-- Subject removal detaches both tasks and planner events and keeps both rows.
set local role authenticated;
select set_config('request.jwt.claim.sub', '0c3e0000-0000-4000-8000-000000000001', true);
select public.remove_subject('0c3e0000-0000-4000-8000-000000000011');
do $$ begin
  assert not exists (select 1 from public.subjects where id = '0c3e0000-0000-4000-8000-000000000011');
  assert (select subject_id is null and revision = 2 and title = 'Event A' and kind = 'class'
    from public.planner_events where id = '0c3e0000-0000-4000-8000-000000000031');
  assert (select subject_id is null and revision = 2 and title = 'Planner task A'
    from public.tasks where id = '0c3e0000-0000-4000-8000-000000000021');
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', true);
do $$ begin
  assert (select array_agg(event_kind order by revision) = array['created', 'subject_detached']
    from public.task_history where task_id = '0c3e0000-0000-4000-8000-000000000021');
  assert (select subject_id = '0c3e0000-0000-4000-8000-000000000012' and revision = 1
    from public.planner_events where id = '0c3e0000-0000-4000-8000-000000000032');
end $$;

-- Deactivated profiles can neither read nor write planner events.
update public.profiles set deletion_requested_at = now()
  where user_id = '0c3e0000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub', '0c3e0000-0000-4000-8000-000000000002', true);
do $$ begin
  assert not exists (select 1 from public.planner_events);
  perform pg_temp.expect($s$insert into public.planner_events(title, starts_at, ends_at)
    values ('Inactive', now(), now() + interval '1 hour')$s$, '42501');
  perform pg_temp.expect($s$update public.planner_events set title = 'Inactive'$s$, '42501');
  perform pg_temp.expect('delete from public.planner_events', '42501');
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', true);

-- Administrative account deletion cascades events, even for a deactivated profile.
set constraints all deferred;
delete from auth.users where id = '0c3e0000-0000-4000-8000-000000000002';
set constraints all immediate;
do $$ begin
  assert not exists (select 1 from public.planner_events where owner_id = '0c3e0000-0000-4000-8000-000000000002');
  assert not exists (select 1 from public.subjects where owner_id = '0c3e0000-0000-4000-8000-000000000002');
  assert not exists (select 1 from public.profiles where user_id = '0c3e0000-0000-4000-8000-000000000002');
  assert exists (select 1 from public.planner_events where id = '0c3e0000-0000-4000-8000-000000000031');
end $$;

-- Deletion running with the owner's own request identity also completes: the
-- planner lock trigger skips the profile that the cascade already removed.
insert into public.planner_events (owner_id, subject_id, title, starts_at, ends_at) values (
  '0c3e0000-0000-4000-8000-000000000001', '0c3e0000-0000-4000-8000-000000000013',
  'Cascade fixture', '2026-12-15 01:00+00', '2026-12-15 02:00+00');
select set_config('request.jwt.claim.sub', '0c3e0000-0000-4000-8000-000000000001', true);
set constraints all deferred;
delete from auth.users where id = '0c3e0000-0000-4000-8000-000000000001';
set constraints all immediate;
select set_config('request.jwt.claim.sub', '', true);
do $$ begin
  assert not exists (select 1 from public.planner_events where owner_id::text like '0c3e0000-%');
  assert not exists (select 1 from public.subjects where owner_id::text like '0c3e0000-%');
  assert not exists (select 1 from public.tasks where owner_id::text like '0c3e0000-%');
  assert not exists (select 1 from public.task_history where owner_id::text like '0c3e0000-%');
end $$;
rollback;
