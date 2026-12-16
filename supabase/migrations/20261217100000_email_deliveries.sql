-- M4-03B weekly email delivery foundation.
-- Adds database-enforced email consent, a shared report finalizer, delivery
-- records with leases and bounded retries, single-use scheduler run tokens,
-- hashed unsubscribe tokens and retention cleanup. Nothing here schedules a
-- job, calls the network or configures a provider. The planned sender is a
-- Supabase Edge Function that holds the only privileged key, and every
-- function it may call is granted to service_role alone.

-- ---------------------------------------------------------------------------
-- Consent
-- ---------------------------------------------------------------------------

-- weekly_email_enabled stays the only client-writable email column. The
-- database records the consent instant whenever the preference turns on and
-- clears it when it turns off; nothing else may set it.
alter table public.profiles add column weekly_email_consented_at timestamptz;
alter table public.profiles add constraint profiles_weekly_email_consent
  check (weekly_email_enabled = (weekly_email_consented_at is not null));
grant select (weekly_email_consented_at) on public.profiles to authenticated;

create function unitools_private.track_email_consent()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.weekly_email_consented_at := case when new.weekly_email_enabled then clock_timestamp() end;
  elsif new.weekly_email_enabled is distinct from old.weekly_email_enabled then
    new.weekly_email_consented_at := case when new.weekly_email_enabled then clock_timestamp() end;
  elsif new.weekly_email_consented_at is distinct from old.weekly_email_consented_at then
    raise exception 'Email consent is recorded only by changing the preference' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger track_email_consent
  before insert or update of weekly_email_enabled, weekly_email_consented_at on public.profiles
  for each row execute function unitools_private.track_email_consent();

-- ---------------------------------------------------------------------------
-- Shared report finalization
-- ---------------------------------------------------------------------------

-- Locks an active profile by id for callers without a user identity, such as
-- the scheduler. Same lock and error as lock_active_profile.
create function unitools_private.lock_profile(owner uuid)
returns uuid language plpgsql set search_path = '' as $$
begin
  perform 1 from public.profiles
    where user_id = owner and deletion_requested_at is null for update;
  if not found then
    raise exception 'Active profile required' using errcode = '42501';
  end if;
  return owner;
end;
$$;

-- The body of get_my_report after its checks and profile lock, unchanged. The
-- caller must hold the owner's profile lock under READ COMMITTED; the cutoff
-- and every read come after it.
create function unitools_private.report_at(actor uuid, period_at timestamptz)
returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  cutoff timestamptz;
  period record;
  account_created timestamptz;
  stored public.weekly_reports%rowtype;
  metrics jsonb;
begin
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

-- Same checks, lock and order as before; the body now lives in report_at.
create or replace function public.get_my_report(period_at timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Reports require READ COMMITTED isolation' using errcode = '0A000';
  end if;
  if period_at is null or not isfinite(period_at) then
    raise exception 'Invalid report period' using errcode = '22023';
  end if;
  return unitools_private.report_at(unitools_private.lock_active_profile(), period_at);
end;
$$;

-- Finalizes the owner's ended period containing period_at through the same
-- path as get_my_report and returns the stored snapshot. Only the database
-- owner may run it. This takes the profile lock for report reads; it does not
-- address privileged task writes, which remain separate technical debt.
create function unitools_private.finalize_report_for(owner uuid, period_at timestamptz)
returns public.weekly_reports language plpgsql volatile set search_path = '' as $$
declare
  report jsonb;
  stored public.weekly_reports%rowtype;
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Reports require READ COMMITTED isolation' using errcode = '0A000';
  end if;
  if owner is null or period_at is null or not isfinite(period_at) then
    raise exception 'Invalid report period' using errcode = '22023';
  end if;
  report := unitools_private.report_at(unitools_private.lock_profile(owner), period_at);
  if report->>'status' <> 'final' then
    raise exception 'Report period has not ended' using errcode = '22023';
  end if;
  select * into stored from public.weekly_reports r
    where r.owner_id = owner and r.period_start = (report->>'period_start')::timestamptz;
  return stored;
end;
$$;

-- ---------------------------------------------------------------------------
-- Delivery records
-- ---------------------------------------------------------------------------

-- One logical email per finalized report. The payload holds totals only and
-- never changes. No raw recipient address, request body or unsubscribe token
-- is stored: the recipient and request are kept as SHA-256 hashes so every
-- attempt can be checked against the first.
create table public.email_deliveries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(user_id) on delete cascade,
  report_id uuid not null unique,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  recipient_hash bytea not null check (octet_length(recipient_hash) = 32),
  request_sha256 bytea check (octet_length(request_sha256) = 32),
  unsubscribe_token_hash bytea check (octet_length(unsubscribe_token_hash) = 32),
  status text not null default 'scheduled' check (status in (
    'scheduled', 'claimed', 'retry_wait', 'accepted', 'delivered', 'bounced',
    'failed', 'unconfirmed', 'cancelled', 'expired')),
  status_reason text check (status_reason in (
    'consent_withdrawn', 'account_inactive', 'recipient_changed', 'recipient_unconfirmed',
    'provider_rejected', 'idempotency_mismatch', 'request_changed', 'attempts_exhausted',
    'window_closed')),
  scheduled_for timestamptz not null,
  deadline timestamptz not null,
  next_attempt_at timestamptz,
  attempts smallint not null default 0 check (attempts between 0 and 5),
  -- Set once any attempt may have reached the provider without a known outcome.
  uncertain boolean not null default false,
  first_attempt_at timestamptz,
  last_attempt_at timestamptz,
  lease_token uuid,
  lease_expires_at timestamptz,
  provider_message_id text check (char_length(provider_message_id) between 1 and 128),
  accepted_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  foreign key (owner_id, report_id) references public.weekly_reports(owner_id, id) on delete cascade,
  check (isfinite(scheduled_for) and deadline = scheduled_for + interval '24 hours'),
  check ((status = 'claimed') = (lease_token is not null and lease_expires_at is not null)),
  check (status not in ('scheduled', 'retry_wait') or next_attempt_at is not null),
  check ((attempts = 0) = (first_attempt_at is null)),
  check (not uncertain or attempts > 0),
  check (status not in ('accepted', 'delivered', 'bounced')
    or (provider_message_id is not null and accepted_at is not null)),
  check ((status = 'delivered') = (delivered_at is not null) or status = 'bounced'),
  check ((status_reason is not null) = (status in ('failed', 'unconfirmed', 'cancelled', 'expired')))
);
create index email_deliveries_due on public.email_deliveries (next_attempt_at)
  where status in ('scheduled', 'retry_wait');
create index email_deliveries_leases on public.email_deliveries (lease_expires_at)
  where status = 'claimed';
create index email_deliveries_owner on public.email_deliveries (owner_id, scheduled_for);
create unique index email_deliveries_provider_message on public.email_deliveries (provider_message_id)
  where provider_message_id is not null;

-- Students may read the status of their own emails, without hashes, leases,
-- provider references, attempt details or reasons. Only the functions below
-- write; service_role gets no direct table access either.
alter table public.email_deliveries enable row level security;
revoke all on public.email_deliveries from public, anon, authenticated, service_role;
grant select (id, owner_id, report_id, status, scheduled_for, accepted_at, delivered_at, created_at)
  on public.email_deliveries to authenticated;
create policy own_active_email_deliveries on public.email_deliveries for select to authenticated
  using (owner_id = (select auth.uid()) and exists (
    select 1 from public.profiles p where p.user_id = owner_id and p.deletion_requested_at is null
  ));

-- Identity, payload, recipient and timing never change. Request and
-- unsubscribe hashes and the provider reference are written once. Statuses
-- only move forward.
create function unitools_private.guard_email_delivery()
returns trigger language plpgsql set search_path = '' as $$
begin
  if row(new.id, new.owner_id, new.report_id, new.payload, new.recipient_hash,
         new.scheduled_for, new.deadline, new.created_at)
     is distinct from row(old.id, old.owner_id, old.report_id, old.payload, old.recipient_hash,
         old.scheduled_for, old.deadline, old.created_at)
     or (old.request_sha256 is not null and new.request_sha256 is distinct from old.request_sha256)
     or (old.unsubscribe_token_hash is not null
         and new.unsubscribe_token_hash is distinct from old.unsubscribe_token_hash)
     or (old.provider_message_id is not null
         and new.provider_message_id is distinct from old.provider_message_id)
     or new.attempts < old.attempts
     or (old.uncertain and not new.uncertain) then
    raise exception 'Email delivery fields are immutable' using errcode = '42501';
  end if;
  if new.status <> old.status and not (old.status, new.status) in (
    ('scheduled', 'claimed'), ('scheduled', 'cancelled'), ('scheduled', 'expired'),
    ('retry_wait', 'claimed'), ('retry_wait', 'cancelled'), ('retry_wait', 'expired'),
    ('retry_wait', 'failed'), ('retry_wait', 'unconfirmed'),
    ('claimed', 'accepted'), ('claimed', 'retry_wait'), ('claimed', 'failed'),
    ('claimed', 'unconfirmed'), ('claimed', 'cancelled'),
    ('accepted', 'delivered'), ('accepted', 'bounced'), ('delivered', 'bounced')
  ) then
    raise exception 'Invalid email delivery transition % to %', old.status, new.status
      using errcode = '55000';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
create trigger guard_email_delivery before update on public.email_deliveries
  for each row execute function unitools_private.guard_email_delivery();

-- Single-use, short-lived authorization for one sender run. The scheduler
-- issues a random token and stores only its hash; the sender presents it once
-- to claim work. A leaked token is useless after use or after five minutes.
create table unitools_private.email_delivery_runs (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  check (expires_at > issued_at and expires_at <= issued_at + interval '5 minutes')
);

-- Unsubscribe tokens, stored as hashes and kept for a year, independent of
-- delivery records so links keep working after delivery-record cleanup.
create table unitools_private.email_unsubscribe_tokens (
  token_hash bytea primary key check (octet_length(token_hash) = 32),
  owner_id uuid not null references public.profiles(user_id) on delete cascade,
  delivery_id uuid not null,
  created_at timestamptz not null,
  expires_at timestamptz not null,
  last_used_at timestamptz,
  check (expires_at > created_at)
);

-- Reports whose delivery record was purged, so cleanup can never requeue them.
create table unitools_private.email_delivery_tombstones (
  report_id uuid primary key,
  owner_id uuid not null references public.profiles(user_id) on delete cascade,
  purged_at timestamptz not null,
  foreign key (owner_id, report_id) references public.weekly_reports(owner_id, id) on delete cascade
);
revoke all on unitools_private.email_delivery_runs, unitools_private.email_unsubscribe_tokens,
  unitools_private.email_delivery_tombstones from public, anon, authenticated, service_role;

-- Withdrawing consent or deactivating the account cancels queued emails. An
-- email already claimed is rechecked before the provider call; once the
-- provider has accepted it, it can no longer be recalled. Students opt out
-- through their own profile update, so the trigger runs with the owner's
-- rights to reach delivery records; trigger functions cannot be called
-- directly.
create function unitools_private.cancel_queued_emails()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.email_deliveries d
    set status = 'cancelled',
        status_reason = case when new.deletion_requested_at is not null
          then 'account_inactive' else 'consent_withdrawn' end,
        next_attempt_at = null
    where d.owner_id = new.user_id and d.status in ('scheduled', 'retry_wait');
  return null;
end;
$$;
create trigger cancel_queued_emails
  after update of weekly_email_enabled, deletion_requested_at on public.profiles
  for each row
  when ((old.weekly_email_enabled and not new.weekly_email_enabled)
    or (old.deletion_requested_at is null and new.deletion_requested_at is not null))
  execute function unitools_private.cancel_queued_emails();

-- ---------------------------------------------------------------------------
-- Delivery helpers
-- ---------------------------------------------------------------------------

create function unitools_private.email_hash(value text)
returns bytea language sql immutable set search_path = '' as $$
  select pg_catalog.sha256(pg_catalog.convert_to(value, 'UTF8'))
$$;

-- Lowercased so a case-only change is not a different recipient.
create function unitools_private.recipient_hash(email text)
returns bytea language sql immutable set search_path = '' as $$
  select unitools_private.email_hash(pg_catalog.lower(email))
$$;

-- 244 random bits from two version 4 UUIDs, hex encoded.
create function unitools_private.random_token()
returns text language sql volatile set search_path = '' as $$
  select pg_catalog.encode(
    pg_catalog.uuid_send(pg_catalog.gen_random_uuid()) || pg_catalog.uuid_send(pg_catalog.gen_random_uuid()),
    'hex')
$$;

-- The last instant another attempt may start. Once any attempt may have
-- reached the provider, retries stay inside the provider's 24-hour idempotency
-- window, with an hour of margin, so an uncertain send is never repeated
-- outside it.
create function unitools_private.attempt_cutoff(d public.email_deliveries)
returns timestamptz language sql immutable set search_path = '' as $$
  select case when d.uncertain
    then least(d.deadline, d.first_attempt_at + interval '23 hours')
    else d.deadline end
$$;

-- The terminal status for a delivery that may not be attempted again.
create function unitools_private.closing_status(d public.email_deliveries)
returns text language sql immutable set search_path = '' as $$
  select case when d.uncertain then 'unconfirmed' when d.attempts = 0 then 'expired' else 'failed' end
$$;

-- Why the owner or recipient no longer qualifies, or null when the email may
-- be sent. Requires an active profile, current consent and a confirmed address
-- whose hash matches the one recorded when the email was scheduled.
create function unitools_private.email_blocker(d public.email_deliveries, out reason text, out recipient text)
language plpgsql stable set search_path = '' as $$
declare
  profile record;
begin
  select p.weekly_email_enabled, p.deletion_requested_at, u.email, u.email_confirmed_at
    into profile
    from public.profiles p join auth.users u on u.id = p.user_id
    where p.user_id = d.owner_id;
  if not found or profile.deletion_requested_at is not null then
    reason := 'account_inactive';
  elsif not profile.weekly_email_enabled then
    reason := 'consent_withdrawn';
  elsif profile.email is null or profile.email_confirmed_at is null then
    reason := 'recipient_unconfirmed';
  elsif unitools_private.recipient_hash(profile.email) <> d.recipient_hash then
    reason := 'recipient_changed';
  else
    recipient := profile.email;
  end if;
end;
$$;

-- Totals and period labels only: no task titles, subject names or other text
-- the student wrote.
create function unitools_private.email_payload(report public.weekly_reports)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'version', 1,
    'period_start', report.period_start,
    'period_end', report.period_end,
    'reporting_timezone', report.reporting_timezone,
    'local_start_date', report.local_start_date,
    'local_end_date', report.local_end_date,
    'completed_activity', report.metrics->'completed_activity',
    'due', report.metrics->'due',
    'due_completed', report.metrics->'due_completed',
    'due_on_time', report.metrics->'due_on_time',
    'completion_rate', report.metrics->'completion_rate',
    'on_time_rate', report.metrics->'on_time_rate',
    'overdue_at_cutoff', report.metrics->'overdue_at_cutoff'
  )
$$;

-- ---------------------------------------------------------------------------
-- Scheduling (database owner only; the planned cron job runs as postgres)
-- ---------------------------------------------------------------------------

-- The first 08:00 local time at or after a period boundary, in the timezone of
-- the period that starts there.
create function unitools_private.email_target(boundary timestamptz, zone text)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare
  local_date date := (boundary at time zone zone)::date;
  target timestamptz := (local_date + time '08:00') at time zone zone;
begin
  if target < boundary then
    target := ((local_date + 1) + time '08:00') at time zone zone;
  end if;
  return target;
end;
$$;

-- Schedules the email for the owner's most recently ended period when at lies
-- in its window [08:00, 08:00 + 24 hours). Finalizes the report through the
-- shared path. Returns the delivery id, or null when nothing is due.
create function unitools_private.schedule_report_email(owner uuid, at timestamptz)
returns uuid language plpgsql volatile set search_path = '' as $$
declare
  profile record;
  current_period record;
  previous_period record;
  target timestamptz;
  report public.weekly_reports%rowtype;
  delivery uuid;
begin
  select p.created_at, u.email, u.email_confirmed_at into profile
    from public.profiles p join auth.users u on u.id = p.user_id
    where p.user_id = owner and p.weekly_email_enabled and p.deletion_requested_at is null;
  if not found or profile.email is null or profile.email_confirmed_at is null then
    return null;
  end if;
  select * into current_period from unitools_private.reporting_period(owner, at);
  target := unitools_private.email_target(current_period.period_start, current_period.reporting_timezone);
  if at < target or at >= target + interval '24 hours' then
    return null;
  end if;
  select * into previous_period
    from unitools_private.reporting_period(owner, current_period.period_start - interval '1 microsecond');
  if previous_period.period_end <= profile.created_at
     or exists (select 1 from public.email_deliveries d
       where d.owner_id = owner and d.scheduled_for = target) then
    return null;
  end if;
  report := unitools_private.finalize_report_for(owner, previous_period.period_start);
  if exists (select 1 from unitools_private.email_delivery_tombstones t where t.report_id = report.id) then
    return null;
  end if;
  insert into public.email_deliveries (
    owner_id, report_id, payload, recipient_hash, scheduled_for, deadline, next_attempt_at
  ) values (
    owner, report.id, unitools_private.email_payload(report),
    unitools_private.recipient_hash(profile.email), target, target + interval '24 hours', target
  ) on conflict (report_id) do nothing
  returning id into delivery;
  return delivery;
end;
$$;

-- Closes deliveries that may not be attempted again: queued past their
-- cutoff, or claimed with an expired lease past their cutoff.
create function unitools_private.expire_report_emails(at timestamptz)
returns integer language plpgsql volatile set search_path = '' as $$
declare
  closed integer;
begin
  with stale as (
    select d.id,
      d.status = 'claimed' or d.uncertain as uncertain_now
    from public.email_deliveries d
    where (d.status in ('scheduled', 'retry_wait')
        and at >= unitools_private.attempt_cutoff(d))
      or (d.status = 'claimed' and d.lease_expires_at <= at
        and at >= least(d.deadline, d.first_attempt_at + interval '23 hours'))
    for update of d
  )
  update public.email_deliveries d
    set status = case when s.uncertain_now then 'unconfirmed'
                      when d.attempts = 0 then 'expired' else 'failed' end,
        status_reason = 'window_closed',
        uncertain = s.uncertain_now,
        next_attempt_at = null, lease_token = null, lease_expires_at = null
    from stale s where d.id = s.id;
  get diagnostics closed = row_count;
  return closed;
end;
$$;

-- One scheduler pass for every opted-in active owner. Owners are processed in
-- one transaction, so each owner's profile lock is held until the pass
-- commits; the beta's handful of owners keeps that brief. A failure for one
-- owner is reported and does not block the others.
create function unitools_private.run_report_email_scheduler(at timestamptz default clock_timestamp())
returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  owner uuid;
  scheduled integer := 0;
  failed integer := 0;
  closed integer;
begin
  for owner in
    select p.user_id from public.profiles p
    where p.weekly_email_enabled and p.deletion_requested_at is null
    order by p.user_id
  loop
    begin
      if unitools_private.schedule_report_email(owner, at) is not null then
        scheduled := scheduled + 1;
      end if;
    exception when others then
      failed := failed + 1;
      raise warning 'Report email scheduling failed for one owner: %', sqlstate;
    end;
  end loop;
  closed := unitools_private.expire_report_emails(at);
  return jsonb_build_object(
    'scheduled', scheduled,
    'failed', failed,
    'closed', closed,
    'due', exists (
      select 1 from public.email_deliveries d
      where (d.status in ('scheduled', 'retry_wait') and d.next_attempt_at <= at)
         or (d.status = 'claimed' and d.lease_expires_at <= at))
  );
end;
$$;

-- Issues a single-use sender run token and returns it once. The planned
-- dispatcher passes it to the Edge Function through pg_net; no long-lived
-- secret travels that way.
create function unitools_private.issue_report_email_run(at timestamptz default clock_timestamp())
returns text language plpgsql volatile set search_path = '' as $$
declare
  token text := unitools_private.random_token();
begin
  insert into unitools_private.email_delivery_runs (token_hash, issued_at, expires_at)
    values (unitools_private.email_hash(token), at, at + interval '5 minutes');
  return token;
end;
$$;

-- ---------------------------------------------------------------------------
-- Sender protocol (internal versions take the instant for tests)
-- ---------------------------------------------------------------------------

-- Consumes a run token and claims up to max_count due deliveries with fresh
-- five-minute leases, skipping rows another sender holds. Each claim counts as
-- an attempt. Deliveries that may no longer be attempted are closed, and those
-- whose owner or recipient no longer qualifies are cancelled. The recipient is
-- read from Auth for this attempt only and is never stored.
create function unitools_private.claim_report_emails_at(run_token text, max_count integer, at timestamptz)
returns table (
  delivery_id uuid,
  idempotency_key text,
  lease_token uuid,
  attempt smallint,
  recipient text,
  payload jsonb,
  request_sha256 bytea
)
language plpgsql volatile set search_path = '' as $$
declare
  d public.email_deliveries%rowtype;
  blocker record;
  stale boolean;
begin
  if max_count is null or max_count < 1 or max_count > 25 then
    raise exception 'max_count must be between 1 and 25' using errcode = '22023';
  end if;
  update unitools_private.email_delivery_runs r set consumed_at = at
    where r.token_hash = unitools_private.email_hash(coalesce(run_token, ''))
      and r.consumed_at is null and r.issued_at <= at and r.expires_at > at;
  if not found then
    raise exception 'Invalid or used sender run' using errcode = '42501';
  end if;

  -- One row at a time: a FOR loop over a locking query prefetches rows and
  -- would lock more than it claims, starving concurrent senders.
  loop
    select * into d from public.email_deliveries e
      where (e.status in ('scheduled', 'retry_wait') and e.next_attempt_at <= at)
         or (e.status = 'claimed' and e.lease_expires_at <= at)
      order by coalesce(e.next_attempt_at, e.lease_expires_at), e.id
      limit 1
      for update skip locked;
    exit when not found;
    -- An expired lease means an earlier attempt may have reached the provider.
    stale := d.status = 'claimed';
    d.uncertain := d.uncertain or stale;
    if at >= unitools_private.attempt_cutoff(d) or d.attempts >= 5 then
      update public.email_deliveries e
        set status = unitools_private.closing_status(d),
            status_reason = case when d.attempts >= 5 then 'attempts_exhausted' else 'window_closed' end,
            uncertain = d.uncertain, next_attempt_at = null, lease_token = null, lease_expires_at = null
        where e.id = d.id;
      continue;
    end if;
    select * into blocker from unitools_private.email_blocker(d);
    if blocker.reason is not null then
      update public.email_deliveries e
        set status = 'cancelled', status_reason = blocker.reason, uncertain = d.uncertain,
            next_attempt_at = null, lease_token = null, lease_expires_at = null
        where e.id = d.id;
      continue;
    end if;
    update public.email_deliveries e
      set status = 'claimed', uncertain = d.uncertain,
          lease_token = pg_catalog.gen_random_uuid(), lease_expires_at = at + interval '5 minutes',
          attempts = e.attempts + 1, first_attempt_at = coalesce(e.first_attempt_at, at),
          last_attempt_at = at, next_attempt_at = null
      where e.id = d.id
      returning e.id, e.id::text, e.lease_token, e.attempts, e.payload, e.request_sha256
      into delivery_id, idempotency_key, lease_token, attempt, payload, request_sha256;
    recipient := blocker.recipient;
    max_count := max_count - 1;
    return next;
    exit when max_count = 0;
  end loop;
end;
$$;

-- Called immediately before each provider request. Rechecks the owner,
-- consent and recipient under a share lock on the profile, so a concurrent
-- opt-out either commits first and cancels the email, or commits after this
-- check. Records the request and unsubscribe token hashes on the first attempt
-- and requires identical hashes on every retry. Returns true only when the
-- sender may call the provider.
create function unitools_private.prepare_report_email_at(
  delivery uuid, lease uuid, request_hash bytea, unsubscribe_hash bytea, at timestamptz
)
returns boolean language plpgsql volatile set search_path = '' as $$
declare
  owner uuid;
  d public.email_deliveries%rowtype;
  blocker record;
begin
  if octet_length(request_hash) is distinct from 32 or octet_length(unsubscribe_hash) is distinct from 32 then
    raise exception 'Request and unsubscribe hashes must be SHA-256' using errcode = '22023';
  end if;
  select e.owner_id into owner from public.email_deliveries e where e.id = delivery;
  if not found then
    return false;
  end if;
  -- Profile before delivery, the same order as the opt-out trigger.
  perform 1 from public.profiles p where p.user_id = owner for share;
  select * into d from public.email_deliveries e where e.id = delivery for update;
  if d.status <> 'claimed' or d.lease_token is distinct from lease or d.lease_expires_at <= at then
    return false;
  end if;
  select * into blocker from unitools_private.email_blocker(d);
  if blocker.reason is not null then
    update public.email_deliveries e
      set status = 'cancelled', status_reason = blocker.reason, lease_token = null, lease_expires_at = null
      where e.id = d.id;
    return false;
  end if;
  if d.request_sha256 is null then
    insert into unitools_private.email_unsubscribe_tokens (token_hash, owner_id, delivery_id, created_at, expires_at)
      values (unsubscribe_hash, owner, d.id, at, at + interval '365 days')
      on conflict (token_hash) do nothing;
    if not exists (select 1 from unitools_private.email_unsubscribe_tokens t
        where t.token_hash = unsubscribe_hash and t.owner_id = owner and t.delivery_id = d.id) then
      raise exception 'Unsubscribe token already belongs to another email' using errcode = '23505';
    end if;
    update public.email_deliveries e
      set request_sha256 = request_hash, unsubscribe_token_hash = unsubscribe_hash
      where e.id = d.id;
    return true;
  end if;
  if d.request_sha256 = request_hash and d.unsubscribe_token_hash = unsubscribe_hash then
    return true;
  end if;
  -- A different request under the same idempotency key would be rejected by
  -- the provider, or would be a different email. Never send it.
  update public.email_deliveries e
    set status = 'failed', status_reason = 'request_changed', lease_token = null, lease_expires_at = null
    where e.id = d.id;
  return false;
end;
$$;

-- Records the provider outcome of one attempt under its lease.
--   accepted            the provider accepted the message (not yet delivered)
--   rejected            a definitive rejection; never retried
--   idempotency_mismatch the key was used with a different request; never retried
--   rate_limited        rejected before sending; retried with backoff
--   concurrent_request  another request with this key is still in progress;
--                       retried shortly, inside the idempotency window
--   uncertain           timeout, network failure or server error; the message
--                       may have been sent, so retries stay in the window
-- Returns false when the lease is no longer this sender's.
create function unitools_private.complete_report_email_at(
  delivery uuid, lease uuid, outcome text, message_id text, at timestamptz
)
returns boolean language plpgsql volatile set search_path = '' as $$
declare
  d public.email_deliveries%rowtype;
  delay interval;
  next_at timestamptz;
begin
  if outcome is null or outcome not in (
    'accepted', 'rejected', 'idempotency_mismatch', 'rate_limited', 'concurrent_request', 'uncertain') then
    raise exception 'Unknown delivery outcome' using errcode = '22023';
  end if;
  if outcome = 'accepted' and (message_id is null or char_length(message_id) not between 1 and 128) then
    raise exception 'An accepted email needs the provider message id' using errcode = '22023';
  end if;
  select * into d from public.email_deliveries e where e.id = delivery for update;
  if not found or d.status <> 'claimed' or d.lease_token is distinct from lease then
    return false;
  end if;

  if outcome = 'accepted' then
    update public.email_deliveries e
      set status = 'accepted', accepted_at = at, provider_message_id = message_id,
          lease_token = null, lease_expires_at = null
      where e.id = d.id;
    return true;
  elsif outcome in ('rejected', 'idempotency_mismatch') then
    update public.email_deliveries e
      set status = 'failed',
          status_reason = case outcome when 'rejected' then 'provider_rejected' else 'idempotency_mismatch' end,
          lease_token = null, lease_expires_at = null
      where e.id = d.id;
    return true;
  end if;

  d.uncertain := d.uncertain or outcome in ('concurrent_request', 'uncertain');
  delay := case
    when outcome = 'concurrent_request' then interval '1 minute'
    else (array[interval '5 minutes', interval '15 minutes', interval '45 minutes', interval '90 minutes'])
      [least(d.attempts, 4)]
  end;
  next_at := at + delay;
  if d.attempts >= 5 or next_at >= unitools_private.attempt_cutoff(d) then
    update public.email_deliveries e
      set status = unitools_private.closing_status(d),
          status_reason = case when d.attempts >= 5 then 'attempts_exhausted' else 'window_closed' end,
          uncertain = d.uncertain, lease_token = null, lease_expires_at = null
      where e.id = d.id;
  else
    update public.email_deliveries e
      set status = 'retry_wait', uncertain = d.uncertain, next_attempt_at = next_at,
          lease_token = null, lease_expires_at = null
      where e.id = d.id;
  end if;
  return true;
end;
$$;

-- Records a provider delivery event for an accepted email. Acceptance alone
-- never counts as delivery.
create function unitools_private.record_report_email_event_at(message_id text, event text, at timestamptz)
returns boolean language plpgsql volatile set search_path = '' as $$
begin
  if event is null or event not in ('delivered', 'bounced') then
    raise exception 'Unknown delivery event' using errcode = '22023';
  end if;
  update public.email_deliveries e
    set status = event, delivered_at = case when event = 'delivered' then at else e.delivered_at end
    where e.provider_message_id = message_id
      and ((event = 'delivered' and e.status = 'accepted')
        or (event = 'bounced' and e.status in ('accepted', 'delivered')));
  return found;
end;
$$;

-- Deletes finished delivery records older than 90 days, leaving a tombstone
-- per report so it is never requeued, and removes expired unsubscribe tokens
-- and old run tokens. Unsubscribe tokens outlive their delivery records.
create function unitools_private.purge_report_emails(at timestamptz default clock_timestamp())
returns integer language plpgsql volatile set search_path = '' as $$
declare
  purged integer;
begin
  with removed as (
    delete from public.email_deliveries d
    where d.created_at < at - interval '90 days'
      and d.status in ('accepted', 'delivered', 'bounced', 'failed', 'unconfirmed', 'cancelled', 'expired')
    returning d.report_id, d.owner_id
  )
  insert into unitools_private.email_delivery_tombstones (report_id, owner_id, purged_at)
    select report_id, owner_id, at from removed
    on conflict (report_id) do nothing;
  get diagnostics purged = row_count;
  delete from unitools_private.email_unsubscribe_tokens t where t.expires_at <= at;
  delete from unitools_private.email_delivery_runs r where r.expires_at <= at - interval '1 day';
  return purged;
end;
$$;

-- ---------------------------------------------------------------------------
-- Callable entry points
-- ---------------------------------------------------------------------------

create function public.claim_report_emails(run_token text, max_count integer default 10)
returns table (
  delivery_id uuid,
  idempotency_key text,
  lease_token uuid,
  attempt smallint,
  recipient text,
  payload jsonb,
  request_sha256 bytea
)
language sql volatile security definer set search_path = '' as $$
  select * from unitools_private.claim_report_emails_at(run_token, max_count, clock_timestamp())
$$;

create function public.prepare_report_email(
  delivery_id uuid, lease_token uuid, request_sha256 bytea, unsubscribe_token_hash bytea
)
returns boolean language sql volatile security definer set search_path = '' as $$
  select unitools_private.prepare_report_email_at(
    delivery_id, lease_token, request_sha256, unsubscribe_token_hash, clock_timestamp())
$$;

create function public.complete_report_email(
  delivery_id uuid, lease_token uuid, outcome text, provider_message_id text default null
)
returns boolean language sql volatile security definer set search_path = '' as $$
  select unitools_private.complete_report_email_at(
    delivery_id, lease_token, outcome, provider_message_id, clock_timestamp())
$$;

create function public.record_report_email_event(provider_message_id text, event text)
returns boolean language sql volatile security definer set search_path = '' as $$
  select unitools_private.record_report_email_event_at(provider_message_id, event, clock_timestamp())
$$;

-- Turns weekly emails off for the token's owner. Always returns nothing, so
-- it reveals nothing about tokens. VOLATILE, so the Data API refuses it on
-- GET, which runs read-only; only a POST can unsubscribe.
create function public.unsubscribe_report_emails(token text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  owner uuid;
begin
  if token is null or char_length(token) not between 32 and 128 then
    return;
  end if;
  update unitools_private.email_unsubscribe_tokens t
    set last_used_at = clock_timestamp()
    where t.token_hash = unitools_private.email_hash(token) and t.expires_at > clock_timestamp()
    returning t.owner_id into owner;
  if owner is not null then
    update public.profiles p set weekly_email_enabled = false
      where p.user_id = owner and p.weekly_email_enabled;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------

revoke all on function
  unitools_private.track_email_consent(), unitools_private.lock_profile(uuid),
  unitools_private.report_at(uuid, timestamptz), unitools_private.finalize_report_for(uuid, timestamptz),
  unitools_private.guard_email_delivery(), unitools_private.cancel_queued_emails(),
  unitools_private.email_hash(text), unitools_private.recipient_hash(text), unitools_private.random_token(),
  unitools_private.attempt_cutoff(public.email_deliveries),
  unitools_private.closing_status(public.email_deliveries),
  unitools_private.email_blocker(public.email_deliveries),
  unitools_private.email_payload(public.weekly_reports),
  unitools_private.email_target(timestamptz, text), unitools_private.schedule_report_email(uuid, timestamptz),
  unitools_private.expire_report_emails(timestamptz), unitools_private.run_report_email_scheduler(timestamptz),
  unitools_private.issue_report_email_run(timestamptz),
  unitools_private.claim_report_emails_at(text, integer, timestamptz),
  unitools_private.prepare_report_email_at(uuid, uuid, bytea, bytea, timestamptz),
  unitools_private.complete_report_email_at(uuid, uuid, text, text, timestamptz),
  unitools_private.record_report_email_event_at(text, text, timestamptz),
  unitools_private.purge_report_emails(timestamptz)
  from public, anon, authenticated, service_role;

revoke all on function
  public.claim_report_emails(text, integer), public.prepare_report_email(uuid, uuid, bytea, bytea),
  public.complete_report_email(uuid, uuid, text, text), public.record_report_email_event(text, text),
  public.unsubscribe_report_emails(text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.claim_report_emails(text, integer), public.prepare_report_email(uuid, uuid, bytea, bytea),
  public.complete_report_email(uuid, uuid, text, text), public.record_report_email_event(text, text)
  to service_role;
grant execute on function public.unsubscribe_report_emails(text) to anon, authenticated, service_role;
