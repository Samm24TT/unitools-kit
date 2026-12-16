-- M4-01B weekly reporting foundation.
-- Adds immutable weekly report snapshots, restricted reporting functions and a
-- post-lock insert timestamp for tasks. Email delivery is deferred to M4-03.

-- Task inserts previously took created_at and updated_at from now(), the
-- transaction start, which can precede the profile lock. The statement-level
-- serialize_task_writes trigger takes the owner's profile lock before row
-- triggers run, so stamping here assigns every task history timestamp while
-- that lock is held. Finalization relies on this.
create function unitools_private.stamp_task_insert()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.created_at := clock_timestamp();
  new.updated_at := new.created_at;
  return new;
end;
$$;
create trigger stamp_task_insert before insert on public.tasks
  for each row execute function unitools_private.stamp_task_insert();

create table public.weekly_reports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(user_id) on delete cascade,
  -- Canonical period identifier: the UTC instant at which the period starts.
  period_start timestamptz not null check (isfinite(period_start)),
  period_end timestamptz not null check (isfinite(period_end)),
  reporting_timezone text not null,
  local_start_date date not null,
  -- Inclusive last local date of the period in reporting_timezone.
  local_end_date date not null,
  metrics jsonb not null check (jsonb_typeof(metrics) = 'object'),
  metrics_version smallint not null check (metrics_version >= 1),
  finalized_at timestamptz not null default clock_timestamp(),
  unique (owner_id, period_start),
  unique (owner_id, id),
  check (period_end > period_start),
  check (local_end_date >= local_start_date),
  check (finalized_at >= period_end)
);

alter table public.weekly_reports enable row level security;
revoke all on public.weekly_reports from public, anon, authenticated;
grant select on public.weekly_reports to authenticated;
create policy own_active_weekly_reports on public.weekly_reports for select to authenticated
  using (owner_id = (select auth.uid()) and exists (
    select 1 from public.profiles p where p.user_id = owner_id and p.deletion_requested_at is null
  ));

-- Snapshots never change once written. Deletion remains possible so account
-- deletion cascades.
create function unitools_private.reject_report_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Weekly reports are immutable' using errcode = '42501';
end;
$$;
create trigger reject_report_update before update on public.weekly_reports
  for each row execute function unitools_private.reject_report_update();

-- The earliest instant whose local date in the timezone is on or after the day.
-- A skipped local midnight resolves to the transition instant and a repeated
-- midnight to its earlier occurrence, matching the application's localDayStart.
create function unitools_private.local_day_start(target_date date, zone text)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare
  nominal constant timestamptz := target_date::timestamp at time zone 'UTC';
  sample timestamptz;
  candidate timestamptz;
  best timestamptz;
  low timestamptz;
  high timestamptz;
  middle timestamptz;
begin
  foreach sample in array array[
    nominal - interval '36 hours', nominal, nominal + interval '36 hours'
  ] loop
    candidate := nominal - ((sample at time zone zone) - (sample at time zone 'UTC'));
    if (candidate at time zone zone) = target_date::timestamp and (best is null or candidate < best) then
      best := candidate;
    end if;
  end loop;
  if best is not null then
    return best;
  end if;
  -- Local midnight was skipped. Offsets lie within -12 and +14 hours, so the
  -- local date is before the day at low and on or after it at high.
  low := nominal - interval '15 hours';
  high := nominal + interval '14 hours';
  while high - low > interval '1 microsecond' loop
    middle := low + (high - low) / 2;
    if (middle at time zone zone)::date >= target_date then
      high := middle;
    else
      low := middle;
    end if;
  end loop;
  return high;
end;
$$;

-- The reporting period containing an instant. Periods are contiguous and never
-- overlap. Within each reporting timezone segment of the profile's schedule,
-- periods run between local Monday midnights. The first period of a segment
-- after a change runs from the change to the first Monday midnight in the new
-- timezone at least 84 hours later, merging short leftovers. Every period is
-- clipped to the next schedule entry, so a later change can shorten it.
create function unitools_private.reporting_period(
  owner uuid,
  at timestamptz,
  out period_start timestamptz,
  out period_end timestamptz,
  out reporting_timezone text
)
language plpgsql stable set search_path = '' as $$
declare
  segment_start timestamptz;
  segment_end timestamptz;
  monday date;
  boundary timestamptz;
  first_boundary timestamptz;
begin
  if at is null or not isfinite(at) then
    raise exception 'Invalid report instant' using errcode = '22023';
  end if;
  select entry->>'timezone', (entry->>'effective_at')::timestamptz
    into reporting_timezone, segment_start
    from public.profiles p cross join lateral jsonb_array_elements(p.reporting_timezone_schedule) entry
    where p.user_id = owner and (entry->>'effective_at')::timestamptz <= at
    order by (entry->>'effective_at')::timestamptz desc
    limit 1;
  if reporting_timezone is null then
    raise exception 'Reporting schedule unavailable' using errcode = 'P0002';
  end if;
  select min((entry->>'effective_at')::timestamptz) into segment_end
    from public.profiles p cross join lateral jsonb_array_elements(p.reporting_timezone_schedule) entry
    where p.user_id = owner and (entry->>'effective_at')::timestamptz > at;

  -- Regular period: the latest local Monday midnight at or before the instant.
  monday := (at at time zone reporting_timezone)::date;
  monday := monday - (extract(isodow from monday)::integer - 1);
  boundary := unitools_private.local_day_start(monday, reporting_timezone);
  if boundary > at then
    monday := monday - 7;
    boundary := unitools_private.local_day_start(monday, reporting_timezone);
  end if;
  period_start := boundary;
  period_end := unitools_private.local_day_start(monday + 7, reporting_timezone);

  if isfinite(segment_start) then
    -- Transition period after a timezone change.
    monday := ((segment_start + interval '84 hours') at time zone reporting_timezone)::date;
    monday := monday - (extract(isodow from monday)::integer - 1);
    first_boundary := unitools_private.local_day_start(monday, reporting_timezone);
    if first_boundary < segment_start + interval '84 hours' then
      first_boundary := unitools_private.local_day_start(monday + 7, reporting_timezone);
    end if;
    if at < first_boundary then
      period_start := segment_start;
      period_end := first_boundary;
    end if;
    period_start := greatest(period_start, segment_start);
  end if;
  if segment_end is not null then
    period_end := least(period_end, segment_end);
  end if;
end;
$$;

-- Report metrics for [period_start, period_end), reconstructing each task's
-- state at the cutoff from history rows with occurred_at < cutoff, highest
-- revision first. Deadline membership always uses the full period. VOLATILE so
-- each statement reads with a snapshot taken after the caller's lock.
create function unitools_private.period_metrics(
  owner uuid,
  period_start timestamptz,
  period_end timestamptz,
  cutoff timestamptz,
  reporting_timezone text
)
returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  result jsonb;
begin
  with history as (
    select * from public.task_history h
    where h.owner_id = owner and h.occurred_at < cutoff
  ),
  state as (
    select distinct on (h.task_id) h.task_id, h.revision, h.status, h.due_at, h.completed_at,
      h.deleted_at, h.subject_id_at_event
    from history h
    order by h.task_id, h.revision desc
  ),
  state_subject as (
    -- Removal clears the subject, so a removed task keeps the subject it had
    -- immediately before removal.
    select s.*, case when s.deleted_at is null then s.subject_id_at_event else (
      select h.subject_id_at_event from history h
      where h.task_id = s.task_id and h.revision < s.revision
      order by h.revision desc limit 1
    ) end as subject_at_cutoff
    from state s
  ),
  activity as (
    -- Unique tasks completed at least once in the period, at their latest
    -- completion in the period.
    select distinct on (h.task_id) h.task_id, h.occurred_at as completed_at,
      h.subject_id_at_event as subject_id
    from history h
    where h.event_kind = 'status_changed' and h.status = 'completed'
      and h.occurred_at >= period_start and h.occurred_at < least(period_end, cutoff)
    order by h.task_id, h.revision desc
  ),
  completion_deadline as (
    -- The deadline in effect at each task's latest completion before the cutoff.
    select s.task_id, h.due_at as due_at_completion
    from state s
    join history h on h.task_id = s.task_id and h.event_kind = 'status_changed'
      and h.status = 'completed' and h.occurred_at = s.completed_at
    where s.status = 'completed'
  ),
  cohort as (
    -- Eligible due tasks: deadline at the cutoff inside the period, excluding
    -- tasks cancelled by removal while incomplete.
    select ss.task_id, ss.subject_at_cutoff as subject_id,
      ss.status = 'completed' as completed,
      coalesce(ss.status = 'completed' and ss.completed_at <= ss.due_at
        and (cd.due_at_completion is null or ss.completed_at <= cd.due_at_completion), false) as on_time
    from state_subject ss
    left join completion_deadline cd on cd.task_id = ss.task_id
    where ss.due_at >= period_start and ss.due_at < period_end
      and not (ss.deleted_at is not null and ss.status <> 'completed')
  ),
  days as (
    select d::date as day,
      greatest(unitools_private.local_day_start(d::date, reporting_timezone), period_start) as starts_at,
      least(unitools_private.local_day_start(d::date + 1, reporting_timezone), period_end) as ends_at
    from generate_series(
      (period_start at time zone reporting_timezone)::date::timestamp,
      ((period_end - interval '1 microsecond') at time zone reporting_timezone)::date::timestamp,
      interval '1 day'
    ) d
  ),
  names as (
    select s.id, s.name from public.subjects s where s.owner_id = owner
  ),
  subject_activity as (
    select a.subject_id, count(*) as completed from activity a group by a.subject_id
  ),
  subject_due as (
    select c.subject_id, count(*) as due, count(*) filter (where c.completed) as completed,
      count(*) filter (where c.on_time) as on_time
    from cohort c group by c.subject_id
  )
  select jsonb_build_object(
    'completed_activity', (select count(*) from activity),
    'due', (select count(*) from cohort),
    'due_completed', (select count(*) from cohort where completed),
    'due_on_time', (select count(*) from cohort where on_time),
    'completion_rate', (select case when count(*) = 0 then null
      else round((count(*) filter (where completed))::numeric / count(*), 4) end from cohort),
    'on_time_rate', (select case when count(*) = 0 then null
      else round((count(*) filter (where on_time))::numeric / count(*), 4) end from cohort),
    'overdue_at_cutoff', (select count(*) from state
      where deleted_at is null and status <> 'completed' and due_at < cutoff),
    'daily_activity', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', dd.day, 'starts_at', dd.starts_at, 'ends_at', dd.ends_at,
        'completed', (select count(*) from activity a
          where a.completed_at >= dd.starts_at and a.completed_at < dd.ends_at)
      ) order by dd.day)
      from days dd where dd.starts_at < dd.ends_at
    ), '[]'::jsonb),
    'subject_activity', coalesce((
      select jsonb_agg(jsonb_build_object(
        'subject_id', g.subject_id,
        'subject', case when g.subject_id is null then 'none'
          when n.id is null then 'unavailable' else 'available' end,
        'name', n.name, 'completed', g.completed
      ) order by n.name nulls last, g.subject_id nulls first)
      from subject_activity g left join names n on n.id = g.subject_id
    ), '[]'::jsonb),
    'subject_due_progress', coalesce((
      select jsonb_agg(jsonb_build_object(
        'subject_id', g.subject_id,
        'subject', case when g.subject_id is null then 'none'
          when n.id is null then 'unavailable' else 'available' end,
        'name', n.name, 'due', g.due, 'completed', g.completed, 'on_time', g.on_time
      ) order by n.name nulls last, g.subject_id nulls first)
      from subject_due g left join names n on n.id = g.subject_id
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

create function unitools_private.report_json(report public.weekly_reports)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'status', 'final',
    'period_start', report.period_start,
    'period_end', report.period_end,
    'reporting_timezone', report.reporting_timezone,
    'local_start_date', report.local_start_date,
    'local_end_date', report.local_end_date,
    'metrics_version', report.metrics_version,
    'finalized_at', report.finalized_at,
    'metrics', report.metrics
  );
$$;

-- Returns the caller's report for the period containing period_at. A period
-- that has ended is finalized once and stored; the current period is computed
-- at the current instant and never stored.
create function public.get_my_report(period_at timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid;
  cutoff timestamptz;
  period record;
  account_created timestamptz;
  stored public.weekly_reports%rowtype;
  metrics jsonb;
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Reports require READ COMMITTED isolation' using errcode = '0A000';
  end if;
  if period_at is null or not isfinite(period_at) then
    raise exception 'Invalid report period' using errcode = '22023';
  end if;
  -- Every task history write holds this lock while its timestamp is assigned
  -- and until it commits. The cutoff and all reads come after it.
  actor := unitools_private.lock_active_profile();
  cutoff := clock_timestamp();
  if period_at > cutoff then
    raise exception 'Report period has not started' using errcode = '22023';
  end if;
  select * into period from unitools_private.reporting_period(actor, period_at);
  select p.created_at into account_created from public.profiles p where p.user_id = actor;
  if period.period_end <= account_created then
    raise exception 'Report period precedes the account' using errcode = '22023';
  end if;

  if period.period_end > cutoff then
    return jsonb_build_object(
      'status', 'provisional',
      'period_start', period.period_start,
      'period_end', period.period_end,
      'reporting_timezone', period.reporting_timezone,
      'local_start_date', (period.period_start at time zone period.reporting_timezone)::date,
      'local_end_date', ((period.period_end - interval '1 microsecond') at time zone period.reporting_timezone)::date,
      'metrics_version', 1,
      'cutoff', cutoff,
      'metrics', unitools_private.period_metrics(
        actor, period.period_start, period.period_end, cutoff, period.reporting_timezone)
    );
  end if;

  select * into stored from public.weekly_reports r
    where r.owner_id = actor and r.period_start = period.period_start;
  if found then
    return unitools_private.report_json(stored);
  end if;
  metrics := unitools_private.period_metrics(
    actor, period.period_start, period.period_end, period.period_end, period.reporting_timezone);
  insert into public.weekly_reports (
    owner_id, period_start, period_end, reporting_timezone, local_start_date, local_end_date,
    metrics, metrics_version
  ) values (
    actor, period.period_start, period.period_end, period.reporting_timezone,
    (period.period_start at time zone period.reporting_timezone)::date,
    ((period.period_end - interval '1 microsecond') at time zone period.reporting_timezone)::date,
    metrics, 1
  ) returning * into stored;
  return unitools_private.report_json(stored);
end;
$$;

-- Bounded history of the caller's finalized reports, newest first. Runs as the
-- caller so RLS applies.
create function public.list_my_reports(before_start timestamptz default null, max_count integer default 12)
returns setof public.weekly_reports language plpgsql stable security invoker set search_path = '' as $$
begin
  if max_count is null or max_count < 1 or max_count > 52 then
    raise exception 'max_count must be between 1 and 52' using errcode = '22023';
  end if;
  if before_start is not null and not isfinite(before_start) then
    raise exception 'Invalid pagination cursor' using errcode = '22023';
  end if;
  return query
    select r.* from public.weekly_reports r
    where r.owner_id = (select auth.uid()) and (before_start is null or r.period_start < before_start)
    order by r.period_start desc
    limit max_count;
end;
$$;

revoke all on function unitools_private.stamp_task_insert(), unitools_private.reject_report_update(),
  unitools_private.local_day_start(date, text), unitools_private.reporting_period(uuid, timestamptz),
  unitools_private.period_metrics(uuid, timestamptz, timestamptz, timestamptz, text),
  unitools_private.report_json(public.weekly_reports)
  from public, anon, authenticated;
revoke all on function public.get_my_report(timestamptz), public.list_my_reports(timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.get_my_report(timestamptz), public.list_my_reports(timestamptz, integer)
  to authenticated;
