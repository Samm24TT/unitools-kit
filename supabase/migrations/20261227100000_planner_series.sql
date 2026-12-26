-- M7A-02 weekly repeating events. Existing rows keep their values, and every
-- statement the M6 application sends keeps working.

alter table public.planner_events
  add column series_id uuid,
  -- The original place in the series. It never changes, even if the event moves.
  add column series_index smallint,
  -- The regular slot: when this occurrence happens unless it was moved alone.
  add column series_starts_at timestamptz,
  add column series_ends_at timestamptz,
  -- Computed, so no writer can forget or forge it.
  add column is_time_exception boolean not null generated always as (
    series_id is not null and (starts_at <> series_starts_at or ends_at <> series_ends_at)
  ) stored,
  add constraint planner_events_series_complete check (
    num_nulls(series_id, series_index, series_starts_at, series_ends_at) in (0, 4)
  ),
  add constraint planner_events_series_limit check (series_index between 1 and 26),
  add constraint planner_events_series_slot check (
    isfinite(series_starts_at) and isfinite(series_ends_at)
    and series_ends_at > series_starts_at
    and series_ends_at <= series_starts_at + interval '168 hours'
  );

-- At most one event per place, so at most 26 per series. Also finds "later ones".
create unique index planner_events_series_idx
  on public.planner_events (owner_id, series_id, series_index)
  where series_id is not null;

-- Membership is set once, on insert. Only the regular slot can change later.
grant insert (series_id, series_index, series_starts_at, series_ends_at),
  update (series_starts_at, series_ends_at)
  on public.planner_events to authenticated;

-- As before, plus the regular slot: a series edit that changes only the slot of
-- a moved event must also make older copies of that event stale.
create or replace function unitools_private.prepare_planner_event()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.created_at := old.created_at;
  if row(new.subject_id, new.kind, new.title, new.description, new.starts_at, new.ends_at,
      new.series_starts_at, new.series_ends_at)
     is distinct from row(old.subject_id, old.kind, old.title, old.description, old.starts_at, old.ends_at,
      old.series_starts_at, old.series_ends_at) then
    new.revision := old.revision + 1;
    new.updated_at := clock_timestamp();
  else
    new.revision := old.revision;
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;

-- The three functions run with the caller's own permissions: row-level security
-- and column grants apply inside them. Each validates its payload, locks the
-- caller's active profile before any event, and then writes every row or none.

create function public.create_planner_series(new_series_id uuid, occurrences jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  instant constant text := '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$';
  saved integer;
begin
  if new_series_id is null or coalesce(jsonb_typeof(occurrences), '') <> 'array' then
    raise exception 'Invalid planner series' using errcode = '22023';
  end if;
  if jsonb_array_length(occurrences) not between 2 and 26 or exists (
    select 1 from jsonb_array_elements(occurrences) item
    where not coalesce(case when jsonb_typeof(item) = 'object' then
      item ?& array['kind', 'title', 'description', 'subject_id', 'starts_at', 'ends_at']
      and (select count(*) from jsonb_object_keys(item)) = 6
      and jsonb_typeof(item->'kind') = 'string' and jsonb_typeof(item->'title') = 'string'
      and jsonb_typeof(item->'description') in ('string', 'null')
      and jsonb_typeof(item->'subject_id') in ('string', 'null')
      and item->>'starts_at' ~ instant and item->>'ends_at' ~ instant
    end, false)
  ) then
    raise exception 'Invalid planner series' using errcode = '22023';
  end if;
  perform 1 from public.profiles
    where user_id = (select auth.uid()) and deletion_requested_at is null for update;
  if not found then
    raise exception 'Active profile required' using errcode = '42501';
  end if;
  -- Refuses a repeated submission even when some of the series was removed and
  -- the new payload would fit into the gap.
  if exists (select 1 from public.planner_events
    where owner_id = (select auth.uid()) and series_id = new_series_id) then
    raise exception 'Planner series already saved' using errcode = '23505';
  end if;
  insert into public.planner_events (kind, title, description, subject_id, starts_at, ends_at,
      series_id, series_index, series_starts_at, series_ends_at)
    select c.kind, c.title, c.description, c.subject_id, c.starts_at, c.ends_at,
      new_series_id, o.place, c.starts_at, c.ends_at
    from jsonb_array_elements(occurrences) with ordinality as o(item, place)
    cross join lateral jsonb_to_record(o.item) as c(
      kind text, title text, description text, subject_id uuid,
      starts_at timestamptz, ends_at timestamptz);
  get diagnostics saved = row_count;
  -- A trigger can skip a row without an error. Never keep part of a series.
  if saved <> jsonb_array_length(occurrences) then
    raise exception 'Planner series incomplete';
  end if;
  return saved;
end;
$$;

create function public.update_planner_series(target_series_id uuid, changes jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  instant constant text := '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$';
  expected integer;
  saved integer;
begin
  if target_series_id is null or coalesce(jsonb_typeof(changes), '') <> 'array' then
    raise exception 'Invalid planner changes' using errcode = '22023';
  end if;
  expected := jsonb_array_length(changes);
  if expected not between 1 and 26 or exists (
    select 1 from jsonb_array_elements(changes) item
    where not coalesce(case when jsonb_typeof(item) = 'object' then
      item ?& array['id', 'revision', 'kind', 'title', 'description', 'subject_id',
        'starts_at', 'ends_at', 'series_starts_at', 'series_ends_at']
      and (select count(*) from jsonb_object_keys(item)) = 10
      and jsonb_typeof(item->'id') = 'string' and jsonb_typeof(item->'revision') = 'number'
      and jsonb_typeof(item->'kind') = 'string' and jsonb_typeof(item->'title') = 'string'
      and jsonb_typeof(item->'description') in ('string', 'null')
      and jsonb_typeof(item->'subject_id') in ('string', 'null')
      and item->>'starts_at' ~ instant and item->>'ends_at' ~ instant
      and item->>'series_starts_at' ~ instant and item->>'series_ends_at' ~ instant
    end, false)
  ) then
    raise exception 'Invalid planner changes' using errcode = '22023';
  end if;
  if (select count(distinct (item->>'id')::uuid) from jsonb_array_elements(changes) item) <> expected then
    raise exception 'Duplicate planner events' using errcode = '22023';
  end if;
  perform 1 from public.profiles
    where user_id = (select auth.uid()) and deletion_requested_at is null for update;
  if not found then
    raise exception 'Active profile required' using errcode = '42501';
  end if;
  update public.planner_events e
    set kind = c.kind, title = c.title, description = c.description, subject_id = c.subject_id,
      starts_at = c.starts_at, ends_at = c.ends_at,
      series_starts_at = c.series_starts_at, series_ends_at = c.series_ends_at
    from jsonb_to_recordset(changes) as c(
      id uuid, revision bigint, kind text, title text, description text, subject_id uuid,
      starts_at timestamptz, ends_at timestamptz,
      series_starts_at timestamptz, series_ends_at timestamptz)
    where e.owner_id = (select auth.uid()) and e.series_id = target_series_id
      and e.id = c.id and e.revision = c.revision;
  get diagnostics saved = row_count;
  if saved <> expected then
    raise exception 'Stale planner events' using errcode = 'PT409';
  end if;
  return saved;
end;
$$;

create function public.remove_planner_series(target_series_id uuid, targets jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  expected integer;
  removed integer;
begin
  if target_series_id is null or coalesce(jsonb_typeof(targets), '') <> 'array' then
    raise exception 'Invalid planner removals' using errcode = '22023';
  end if;
  expected := jsonb_array_length(targets);
  if expected not between 1 and 26 or exists (
    select 1 from jsonb_array_elements(targets) item
    where not coalesce(case when jsonb_typeof(item) = 'object' then
      item ?& array['id', 'revision'] and (select count(*) from jsonb_object_keys(item)) = 2
      and jsonb_typeof(item->'id') = 'string' and jsonb_typeof(item->'revision') = 'number'
    end, false)
  ) then
    raise exception 'Invalid planner removals' using errcode = '22023';
  end if;
  if (select count(distinct (item->>'id')::uuid) from jsonb_array_elements(targets) item) <> expected then
    raise exception 'Duplicate planner events' using errcode = '22023';
  end if;
  perform 1 from public.profiles
    where user_id = (select auth.uid()) and deletion_requested_at is null for update;
  if not found then
    raise exception 'Active profile required' using errcode = '42501';
  end if;
  delete from public.planner_events e
    using jsonb_to_recordset(targets) as c(id uuid, revision bigint)
    where e.owner_id = (select auth.uid()) and e.series_id = target_series_id
      and e.id = c.id and e.revision = c.revision;
  get diagnostics removed = row_count;
  if removed <> expected then
    raise exception 'Stale planner events' using errcode = 'PT409';
  end if;
  return removed;
end;
$$;

revoke all on function public.create_planner_series(uuid, jsonb),
  public.update_planner_series(uuid, jsonb), public.remove_planner_series(uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.create_planner_series(uuid, jsonb),
  public.update_planner_series(uuid, jsonb), public.remove_planner_series(uuid, jsonb)
  to authenticated;
