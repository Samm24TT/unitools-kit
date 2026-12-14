create schema if not exists unitools_private;
revoke all on schema unitools_private from public, anon, authenticated;

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  timezone text not null default 'Asia/Kuala_Lumpur',
  reporting_timezone_schedule jsonb not null default '[{"timezone":"Asia/Kuala_Lumpur","effective_at":"-infinity"}]',
  weekly_email_enabled boolean not null default false,
  deletion_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120 and name = btrim(name)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  subject_id uuid,
  title text,
  description text check (char_length(description) <= 4000),
  priority smallint not null default 2 check (priority between 1 and 3),
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed')),
  due_at timestamptz,
  completed_at timestamptz,
  deleted_at timestamptz,
  revision bigint not null default 1 check (revision >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id),
  foreign key (owner_id, subject_id) references public.subjects(owner_id, id)
    on delete no action deferrable initially deferred,
  check ((status = 'completed') = (completed_at is not null)),
  check (
    (deleted_at is null and title is not null and char_length(btrim(title)) between 1 and 200)
    or (deleted_at is not null and title is null and description is null and subject_id is null)
  )
);

create table public.task_history (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  task_id uuid not null,
  revision bigint not null check (revision >= 1),
  occurred_at timestamptz not null,
  event_kind text not null check (event_kind in ('created', 'edited', 'status_changed', 'subject_detached', 'removed')),
  previous_status text check (previous_status in ('pending', 'in_progress', 'completed')),
  status text not null check (status in ('pending', 'in_progress', 'completed')),
  priority smallint not null check (priority between 1 and 3),
  due_at timestamptz,
  completed_at timestamptz,
  deleted_at timestamptz,
  subject_id_at_event uuid,
  unique (owner_id, task_id, revision),
  foreign key (owner_id, task_id) references public.tasks(owner_id, id) on delete cascade,
  check ((status = 'completed') = (completed_at is not null)),
  check ((event_kind = 'created') = (previous_status is null))
);

create index subjects_owner_name_idx on public.subjects (owner_id, name, id);
create index tasks_owner_subject_idx on public.tasks (owner_id, subject_id);
create index tasks_live_deadlines_idx on public.tasks (owner_id, due_at, id)
  where deleted_at is null and due_at is not null;
create index task_history_owner_time_idx on public.task_history (owner_id, occurred_at, task_id, revision);

alter table public.profiles enable row level security;
alter table public.subjects enable row level security;
alter table public.tasks enable row level security;
alter table public.task_history enable row level security;
revoke all on public.profiles, public.subjects, public.tasks, public.task_history
  from public, anon, authenticated;
grant select (user_id, timezone, weekly_email_enabled, deletion_requested_at, created_at, updated_at),
  update (weekly_email_enabled) on public.profiles to authenticated;
grant select, insert (name), update (name) on public.subjects to authenticated;
grant select, insert (subject_id, title, description, priority, due_at),
  update (subject_id, title, description, priority, due_at) on public.tasks to authenticated;

create policy own_active_profile on public.profiles for all to authenticated
  using (user_id = (select auth.uid()) and deletion_requested_at is null)
  with check (user_id = (select auth.uid()) and deletion_requested_at is null);
create policy own_active_subjects on public.subjects for all to authenticated
  using (owner_id = (select auth.uid()) and exists (
    select 1 from public.profiles p where p.user_id = owner_id and p.deletion_requested_at is null
  ))
  with check (owner_id = (select auth.uid()) and exists (
    select 1 from public.profiles p where p.user_id = owner_id and p.deletion_requested_at is null
  ));
create policy own_live_tasks on public.tasks for all to authenticated
  using (owner_id = (select auth.uid()) and deleted_at is null and exists (
    select 1 from public.profiles p where p.user_id = owner_id and p.deletion_requested_at is null
  ))
  with check (owner_id = (select auth.uid()) and deleted_at is null and exists (
    select 1 from public.profiles p where p.user_id = owner_id and p.deletion_requested_at is null
  ));

create function unitools_private.provision_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end;
$$;
create trigger unitools_provision_profile after insert on auth.users
  for each row execute function unitools_private.provision_profile();
insert into public.profiles (user_id) select id from auth.users on conflict (user_id) do nothing;

create function unitools_private.lock_active_profile()
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  perform 1 from public.profiles
    where user_id = actor and deletion_requested_at is null for update;
  if not found then
    raise exception 'Active profile required' using errcode = '42501';
  end if;
  return actor;
end;
$$;

-- Acquire the profile lock before any task or subject row lock. Profile
-- deactivation uses the same row lock through its ordinary UPDATE.
create function unitools_private.lock_owner_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then
    perform unitools_private.lock_active_profile();
  end if;
  return null;
end;
$$;
create trigger serialize_subject_writes before insert or update on public.subjects
  for each statement execute function unitools_private.lock_owner_before_write();
create trigger serialize_task_writes before insert or update on public.tasks
  for each statement execute function unitools_private.lock_owner_before_write();

create function unitools_private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
create trigger touch_profile before update on public.profiles
  for each row execute function unitools_private.touch_updated_at();
create trigger touch_subject before update on public.subjects
  for each row execute function unitools_private.touch_updated_at();

create function unitools_private.prepare_task_revision()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  if new.status is distinct from old.status then
    new.completed_at := case when new.status = 'completed' then new.updated_at end;
  end if;
  if row(new.status, new.priority, new.due_at, new.subject_id, new.deleted_at)
     is distinct from row(old.status, old.priority, old.due_at, old.subject_id, old.deleted_at) then
    new.revision := old.revision + 1;
  end if;
  return new;
end;
$$;
create trigger prepare_task_revision before update on public.tasks
  for each row execute function unitools_private.prepare_task_revision();

create function unitools_private.capture_task_revision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  kind text;
  prior_status text;
begin
  if tg_op = 'INSERT' then
    kind := 'created';
  else
    if new.revision = old.revision then
      return new;
    end if;
    prior_status := old.status;
    kind := case
      when new.deleted_at is distinct from old.deleted_at then 'removed'
      when new.status is distinct from old.status then 'status_changed'
      when old.subject_id is not null and new.subject_id is null then 'subject_detached'
      else 'edited'
    end;
  end if;
  insert into public.task_history (
    owner_id, task_id, revision, occurred_at, event_kind, previous_status,
    status, priority, due_at, completed_at, deleted_at, subject_id_at_event
  ) values (
    new.owner_id, new.id, new.revision, new.updated_at, kind, prior_status,
    new.status, new.priority, new.due_at, new.completed_at, new.deleted_at, new.subject_id
  );
  return new;
end;
$$;
create trigger capture_task_revision after insert or update on public.tasks
  for each row execute function unitools_private.capture_task_revision();

create function public.transition_task(task_id uuid, expected_revision bigint, target_status text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := unitools_private.lock_active_profile();
  task public.tasks%rowtype;
begin
  select * into task from public.tasks
    where id = task_id and owner_id = actor and deleted_at is null for update;
  if not found then
    raise exception 'Task unavailable' using errcode = 'P0002';
  end if;
  if expected_revision is null or target_status is null
     or target_status not in ('pending', 'in_progress', 'completed') then
    raise exception 'Invalid transition arguments' using errcode = '22023';
  end if;
  if task.status = target_status and (
    task.revision = expected_revision or (
      task.revision - 1 = expected_revision and exists (
        select 1 from public.task_history h
        where h.owner_id = actor and h.task_id = task.id
          and h.revision = task.revision and h.event_kind = 'status_changed'
      )
    )
  ) then
    return task.revision;
  end if;
  if task.revision <> expected_revision then
    raise exception 'Stale task revision' using errcode = '40001';
  end if;
  if task.status = 'completed' and target_status <> 'pending' then
    raise exception 'Reopen the task before starting it' using errcode = '22023';
  end if;
  update public.tasks set status = target_status where id = task.id and owner_id = actor
    returning revision into task.revision;
  return task.revision;
end;
$$;

create function public.remove_task(task_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := unitools_private.lock_active_profile();
begin
  update public.tasks
    set deleted_at = clock_timestamp(), title = null, description = null, subject_id = null
    where id = task_id and owner_id = actor and deleted_at is null;
  if not found and not exists (
    select 1 from public.tasks where id = task_id and owner_id = actor
  ) then
    raise exception 'Task unavailable' using errcode = 'P0002';
  end if;
end;
$$;

create function public.remove_subject(subject_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := unitools_private.lock_active_profile();
begin
  perform 1 from public.subjects s where s.id = remove_subject.subject_id and s.owner_id = actor for update;
  if not found then
    raise exception 'Subject unavailable' using errcode = 'P0002';
  end if;
  update public.tasks t set subject_id = null where t.owner_id = actor and t.subject_id = remove_subject.subject_id;
  delete from public.subjects s where s.id = remove_subject.subject_id and s.owner_id = actor;
end;
$$;

create function public.set_profile_timezone(new_timezone text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := unitools_private.lock_active_profile();
  requested_at timestamptz := clock_timestamp();
  active_timezone text;
  effective_at timestamptz;
  elapsed_schedule jsonb;
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new_timezone)
     or (new_timezone <> 'UTC' and (position('/' in new_timezone) = 0 or new_timezone ~ '^(posix|right)/')) then
    raise exception 'Invalid IANA timezone' using errcode = '22023';
  end if;
  select jsonb_agg(entry order by (entry->>'effective_at')::timestamptz)
    into elapsed_schedule
    from public.profiles p cross join lateral jsonb_array_elements(p.reporting_timezone_schedule) entry
    where p.user_id = actor and (entry->>'effective_at')::timestamptz <= requested_at;
  active_timezone := elapsed_schedule->-1->>'timezone';
  effective_at := (date_trunc('week', requested_at at time zone active_timezone) + interval '1 week')
    at time zone active_timezone;
  if new_timezone <> active_timezone then
    elapsed_schedule := elapsed_schedule || jsonb_build_array(
      jsonb_build_object('timezone', new_timezone, 'effective_at', effective_at)
    );
  end if;
  update public.profiles set timezone = new_timezone, reporting_timezone_schedule = elapsed_schedule
    where user_id = actor;
end;
$$;

revoke all on all functions in schema unitools_private from public, anon, authenticated;
revoke all on function public.transition_task(uuid, bigint, text), public.remove_task(uuid),
  public.remove_subject(uuid), public.set_profile_timezone(text) from public, anon, authenticated;
grant execute on function public.transition_task(uuid, bigint, text), public.remove_task(uuid),
  public.remove_subject(uuid), public.set_profile_timezone(text) to authenticated;
