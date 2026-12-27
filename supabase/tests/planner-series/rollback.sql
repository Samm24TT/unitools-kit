-- Undoes 20261227100000_planner_series.sql. NOT a migration: nothing applies this
-- file. If a rollback is ever approved, it becomes a new forward migration, after
-- a backup and only once no deployed application uses the series columns. Every
-- event stays, as an ordinary event; which events belonged together is lost.
drop function public.create_planner_series(uuid, jsonb);
drop function public.update_planner_series(uuid, jsonb);
drop function public.remove_planner_series(uuid, jsonb);
create or replace function unitools_private.prepare_planner_event()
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
drop index public.planner_events_series_idx;
alter table public.planner_events
  drop constraint planner_events_series_complete,
  drop constraint planner_events_series_limit,
  drop constraint planner_events_series_slot,
  drop column is_time_exception,
  drop column series_id,
  drop column series_index,
  drop column series_starts_at,
  drop column series_ends_at;
