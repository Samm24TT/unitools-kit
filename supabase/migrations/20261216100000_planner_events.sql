-- M3-03B planner events. Additive only: existing tables, policies, triggers
-- and functions, including remove_subject, are unchanged.

create table public.planner_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  subject_id uuid,
  kind text not null default 'other' check (kind in ('class', 'study', 'other')),
  -- Trimmed of all leading and trailing whitespace, not only spaces.
  title text not null check (
    char_length(title) between 1 and 200 and title !~ '^[[:space:]]' and title !~ '[[:space:]]$'
  ),
  description text check (char_length(description) <= 4000),
  starts_at timestamptz not null check (isfinite(starts_at)),
  ends_at timestamptz not null check (isfinite(ends_at)),
  revision bigint not null default 1 check (revision >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id),
  constraint planner_events_end_after_start check (ends_at > starts_at),
  -- Adding hours to timestamptz is exact elapsed time, independent of daylight saving.
  constraint planner_events_max_duration check (ends_at <= starts_at + interval '168 hours'),
  -- Same-owner subject reference. Removing the subject keeps the event and clears
  -- only subject_id; owner_id is never nulled.
  constraint planner_events_subject_fk foreign key (owner_id, subject_id)
    references public.subjects(owner_id, id) on delete set null (subject_id)
);

-- Weekly overlap reads: owner_id = $1 and starts_at >= $week_start - interval '168 hours'
-- and starts_at < $week_end and ends_at > $week_start.
create index planner_events_owner_start_idx on public.planner_events (owner_id, starts_at, id);
-- Supports the subject foreign key action when a subject is removed.
create index planner_events_owner_subject_idx on public.planner_events (owner_id, subject_id);

alter table public.planner_events enable row level security;
revoke all on public.planner_events from public, anon, authenticated;
grant select, delete on public.planner_events to authenticated;
grant insert (subject_id, kind, title, description, starts_at, ends_at),
  update (subject_id, kind, title, description, starts_at, ends_at)
  on public.planner_events to authenticated;

create policy own_active_planner_events on public.planner_events for all to authenticated
  using (owner_id = (select auth.uid()) and exists (
    select 1 from public.profiles p where p.user_id = owner_id and p.deletion_requested_at is null
  ))
  with check (owner_id = (select auth.uid()) and exists (
    select 1 from public.profiles p where p.user_id = owner_id and p.deletion_requested_at is null
  ));

-- Acquire the active profile lock before any planner row lock, matching subject
-- and task writes. Deletes are included because authenticated users may delete.
-- Unlike lock_owner_before_write, this skips locking when the caller's profile
-- no longer exists. That state only occurs inside an account-deletion cascade,
-- where the profile row was already deleted by the same transaction and the
-- foreign key actions on planner_events must still complete. RLS rejects any
-- direct write from a caller without an active profile.
create function unitools_private.lock_planner_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null
     and exists (select 1 from public.profiles where user_id = auth.uid()) then
    perform unitools_private.lock_active_profile();
  end if;
  return null;
end;
$$;
create trigger serialize_planner_writes before insert or update or delete on public.planner_events
  for each statement execute function unitools_private.lock_planner_owner();

-- Managed fields: the revision advances on every meaningful editable change,
-- including subject detachment, and is always derived from the stored row.
create function unitools_private.prepare_planner_event()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.created_at := old.created_at;
  if row(new.subject_id, new.kind, new.title, new.description, new.starts_at, new.ends_at)
     is distinct from row(old.subject_id, old.kind, old.title, old.description, old.starts_at, old.ends_at) then
    new.revision := old.revision + 1;
    new.updated_at := clock_timestamp();
  else
    new.revision := old.revision;
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;
create trigger prepare_planner_event before update on public.planner_events
  for each row execute function unitools_private.prepare_planner_event();

-- New functions are executable by PUBLIC by default; the foundation's blanket
-- revoke only covered functions that existed when it ran.
revoke all on function unitools_private.lock_planner_owner(),
  unitools_private.prepare_planner_event() from public, anon, authenticated;
