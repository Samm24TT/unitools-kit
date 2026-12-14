-- Run in a disposable local database after applying the migration.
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
  ('040b0000-0000-4000-8000-000000000001', 'foundation-a@example.com'),
  ('040b0000-0000-4000-8000-000000000002', 'foundation-b@example.com');
update public.profiles set weekly_email_enabled = true
  where user_id = '040b0000-0000-4000-8000-000000000001';
insert into public.profiles (user_id) select id from auth.users on conflict (user_id) do nothing;
do $$ begin
  assert (select count(*) = 2 from public.profiles where user_id::text like '040b0000-%');
  assert (select weekly_email_enabled from public.profiles where user_id = '040b0000-0000-4000-8000-000000000001');
  assert (select timezone = 'Asia/Kuala_Lumpur' and not weekly_email_enabled from public.profiles
    where user_id = '040b0000-0000-4000-8000-000000000002');
end $$;

insert into public.subjects (id, owner_id, name) values
  ('040b0000-0000-4000-8000-000000000011', '040b0000-0000-4000-8000-000000000001', 'Fictional A'),
  ('040b0000-0000-4000-8000-000000000012', '040b0000-0000-4000-8000-000000000002', 'Fictional B');
insert into public.tasks (id, owner_id, subject_id, title, description) values
  ('040b0000-0000-4000-8000-000000000021', '040b0000-0000-4000-8000-000000000001',
    '040b0000-0000-4000-8000-000000000011', 'Task A', 'Fictional note'),
  ('040b0000-0000-4000-8000-000000000022', '040b0000-0000-4000-8000-000000000002',
    '040b0000-0000-4000-8000-000000000012', 'Task B', null);
set constraints all immediate;

set local role anon;
select pg_temp.expect('select * from public.tasks', '42501');
select pg_temp.expect('insert into public.subjects(name) values (''Anonymous'')', '42501');
select pg_temp.expect('select public.remove_task(null)', '42501');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '040b0000-0000-4000-8000-000000000001', true);
do $$ begin
  assert (select count(*) = 1 from public.profiles);
  assert (select count(*) = 1 from public.subjects);
  assert (select count(*) = 1 from public.tasks);
  assert (select priority = 2 and status = 'pending' and completed_at is null from public.tasks);
  update public.tasks set title = 'Forbidden' where id = '040b0000-0000-4000-8000-000000000022';
  assert not found;
end $$;
select pg_temp.expect($s$update public.tasks set owner_id = '040b0000-0000-4000-8000-000000000002'$s$, '42501');
select pg_temp.expect($s$update public.tasks set completed_at = now()$s$, '42501');
select pg_temp.expect($s$update public.tasks set revision = 9$s$, '42501');
select pg_temp.expect($s$update public.tasks set status = 'completed'$s$, '42501');
select pg_temp.expect($s$insert into public.tasks(title, created_at) values ('Forbidden', now())$s$, '42501');
select pg_temp.expect($s$insert into public.tasks(title, owner_id) values ('Forbidden', auth.uid())$s$, '42501');
select pg_temp.expect($s$update public.tasks set priority = 4$s$, '23514');
select pg_temp.expect($s$insert into public.tasks(title) values (' ')$s$, '23514');
select pg_temp.expect($s$update public.tasks set subject_id = '040b0000-0000-4000-8000-000000000012'$s$, '23503');
select pg_temp.expect($s$insert into public.tasks(title, subject_id) values ('Forbidden', '040b0000-0000-4000-8000-000000000012')$s$, '23503');
select pg_temp.expect('delete from public.tasks', '42501');
select pg_temp.expect('delete from public.subjects', '42501');
select pg_temp.expect('select * from public.task_history', '42501');
select pg_temp.expect('insert into public.task_history default values', '42501');
select pg_temp.expect($s$select public.transition_task('040b0000-0000-4000-8000-000000000022', 1, 'completed')$s$, 'P0002');
select pg_temp.expect($s$select public.remove_task('040b0000-0000-4000-8000-000000000022')$s$, 'P0002');
select pg_temp.expect($s$select public.remove_subject('040b0000-0000-4000-8000-000000000012')$s$, 'P0002');
select pg_temp.expect($s$select public.set_profile_timezone('not/a_timezone')$s$, '22023');

savepoint ordinary_insert;
insert into public.subjects (name) values ('User created subject');
insert into public.tasks (title, subject_id)
  select 'User created task', id from public.subjects where name = 'User created subject';
update public.tasks set priority = 1 where title = 'User created task';
do $$ begin
  assert exists (select 1 from public.tasks where title = 'User created task'
    and owner_id = auth.uid() and priority = 1 and revision = 2);
end $$;
rollback to ordinary_insert;

do $$ declare task_id constant uuid := '040b0000-0000-4000-8000-000000000021';
begin
  assert public.transition_task(task_id, 1, 'in_progress') = 2;
  assert public.transition_task(task_id, 2, 'completed') = 3;
  assert public.transition_task(task_id, 2, 'completed') = 3;
  assert (select completed_at is not null from public.tasks where id = task_id);
  perform pg_temp.expect(format('select public.transition_task(%L, 3, %L)', task_id, 'in_progress'), '22023');
  assert public.transition_task(task_id, 3, 'pending') = 4;
  assert (select completed_at is null from public.tasks where id = task_id);
  perform pg_temp.expect(format('select public.transition_task(%L, 2, %L)', task_id, 'completed'), '40001');
  perform public.remove_subject('040b0000-0000-4000-8000-000000000011');
  assert (select subject_id is null and revision = 5 from public.tasks where id = task_id);
  perform public.remove_task(task_id);
  perform public.remove_task(task_id);
  assert not exists (select 1 from public.tasks where id = task_id);
end $$;
select public.set_profile_timezone('Europe/London');
reset role;
select set_config('request.jwt.claim.sub', '', true);

do $$ begin
  assert (select reporting_timezone_schedule->0->>'timezone' = 'Asia/Kuala_Lumpur'
    and reporting_timezone_schedule->1->>'timezone' = 'Europe/London' from public.profiles
    where user_id = '040b0000-0000-4000-8000-000000000001');
  assert (select revision = 6 and title is null and description is null and subject_id is null
    and deleted_at is not null from public.tasks where id = '040b0000-0000-4000-8000-000000000021');
  assert (select array_agg(event_kind order by revision) =
    array['created','status_changed','status_changed','status_changed','subject_detached','removed']
    from public.task_history where task_id = '040b0000-0000-4000-8000-000000000021');
  assert (select completed_at is not null from public.task_history
    where task_id = '040b0000-0000-4000-8000-000000000021' and revision = 3);
end $$;

-- Force the history insert to fail and check that the task write rolls back.
alter table public.task_history add constraint test_reject_priority_3 check (priority <> 3);
set local role authenticated;
select set_config('request.jwt.claim.sub', '040b0000-0000-4000-8000-000000000002', true);
do $$ begin
  assert (select count(*) = 1 from public.tasks);
  perform pg_temp.expect('update public.tasks set priority = 3', '23514');
  assert (select priority = 2 and revision = 1 from public.tasks);
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', true);
alter table public.task_history drop constraint test_reject_priority_3;
select pg_temp.expect($s$update public.tasks set status = 'completed'
  where id = '040b0000-0000-4000-8000-000000000022'$s$, '23514');
select pg_temp.expect($s$update public.task_history set owner_id = '040b0000-0000-4000-8000-000000000001'
  where task_id = '040b0000-0000-4000-8000-000000000022'$s$, '23503');

update public.profiles set deletion_requested_at = now()
  where user_id = '040b0000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub', '040b0000-0000-4000-8000-000000000002', true);
do $$ begin
  assert not exists (select 1 from public.profiles);
  assert not exists (select 1 from public.subjects);
  assert not exists (select 1 from public.tasks);
  perform pg_temp.expect('insert into public.tasks(title) values (''Inactive'')', '42501');
  perform pg_temp.expect('select public.remove_task(null)', '42501');
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', true);
set constraints all deferred;
delete from auth.users where id = '040b0000-0000-4000-8000-000000000002';
set constraints all immediate;
do $$ begin
  assert not exists (select 1 from public.profiles where user_id = '040b0000-0000-4000-8000-000000000002');
  assert not exists (select 1 from public.subjects where owner_id = '040b0000-0000-4000-8000-000000000002');
  assert not exists (select 1 from public.tasks where owner_id = '040b0000-0000-4000-8000-000000000002');
  assert not exists (select 1 from public.task_history where owner_id = '040b0000-0000-4000-8000-000000000002');
  assert (select count(*) = 6 from public.task_history where owner_id = '040b0000-0000-4000-8000-000000000001');
end $$;
rollback;
