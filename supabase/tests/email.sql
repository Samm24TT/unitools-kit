-- Run in a disposable local database after applying all migrations.
-- Every fixture is fictional and the whole suite rolls back. Each delivery
-- scenario uses its own past reporting week, so claims in one scenario never
-- reach another scenario's emails.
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
-- A fictional account with a confirmed address, created before every
-- scripted period, reporting in the given timezone.
create function pg_temp.owner(n integer, zone text default 'Asia/Kuala_Lumpur', enabled boolean default true)
returns uuid language plpgsql as $$
declare
  id uuid := ('0e3a0000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
begin
  insert into auth.users (id, email, email_confirmed_at)
    values (id, 'email-' || n || '@example.com', '2026-10-01 00:00+00');
  update public.profiles set created_at = '2026-10-01 00:00+00', timezone = zone,
      reporting_timezone_schedule = jsonb_build_array(jsonb_build_object('timezone', zone, 'effective_at', '-infinity')),
      weekly_email_enabled = enabled
    where user_id = id;
  return id;
end;
$$;
create function pg_temp.id(n integer) returns uuid language sql as $$
  select ('0e3a0000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
create function pg_temp.delivery(owner uuid) returns public.email_deliveries language sql as $$
  select * from public.email_deliveries where owner_id = owner order by scheduled_for desc limit 1
$$;
-- Claims every due email at the instant through a fresh run token.
create function pg_temp.claim(at timestamptz)
returns table (delivery_id uuid, idempotency_key text, lease_token uuid, attempt smallint,
  recipient text, payload jsonb, request_sha256 bytea)
language sql as $$
  select * from unitools_private.claim_report_emails_at(unitools_private.issue_report_email_run(at), 25, at)
$$;
create function pg_temp.h(value text) returns bytea language sql as $$
  select sha256(convert_to(value, 'UTF8'))
$$;

select pg_temp.owner(1);  -- E1: Kuala Lumpur, scheduler-finalized twin
select pg_temp.owner(2);  -- E2: Kuala Lumpur, user-finalized twin
select pg_temp.owner(3, 'America/New_York');
select pg_temp.owner(4, 'Asia/Kolkata');
select pg_temp.owner(5);  -- E5: changes to Europe/London below
select pg_temp.owner(6, 'Asia/Kuala_Lumpur', false);
select pg_temp.owner(7);  -- E7: unconfirmed address
select pg_temp.owner(8);  -- E8: created after the period ends
-- E9 to E14 opt in at their own scenarios.
select pg_temp.owner(n, 'Asia/Kuala_Lumpur', false) from generate_series(9, 14) n;
update auth.users set email_confirmed_at = null where id = pg_temp.id(7);
update public.profiles set created_at = pg_temp.kl('2026-11-09 03:00') where user_id = pg_temp.id(8);
update public.profiles set reporting_timezone_schedule = jsonb_build_array(
    jsonb_build_object('timezone', 'Asia/Kuala_Lumpur', 'effective_at', '-infinity'),
    jsonb_build_object('timezone', 'Europe/London', 'effective_at', pg_temp.kl('2026-11-09 00:00')))
  where user_id = pg_temp.id(5);

-- ---------------------------------------------------------------------------
-- Consent is recorded by the database
-- ---------------------------------------------------------------------------
do $$ begin
  assert (select weekly_email_consented_at is not null from public.profiles where user_id = pg_temp.id(1));
  assert (select weekly_email_consented_at is null from public.profiles where user_id = pg_temp.id(6));
  assert exists (select 1 from pg_constraint where conname = 'profiles_weekly_email_consent');
end $$;
select pg_temp.expect(
  $s$update public.profiles set weekly_email_consented_at = now() where user_id = pg_temp.id(6)$s$, '42501');
select pg_temp.expect(
  $s$update public.profiles set weekly_email_consented_at = null where user_id = pg_temp.id(1)$s$, '42501');

set local role authenticated;
select set_config('request.jwt.claim.sub', '0e3a0000-0000-4000-8000-000000000006', true);
-- Students change only the preference; the consent instant is not writable.
select pg_temp.expect($s$update public.profiles set weekly_email_consented_at = now()$s$, '42501');
update public.profiles set weekly_email_enabled = true;
do $$ begin
  assert (select weekly_email_consented_at is not null from public.profiles);
end $$;
update public.profiles set weekly_email_enabled = false;
do $$ begin
  assert (select weekly_email_consented_at is null from public.profiles);
end $$;
select set_config('request.jwt.claim.sub', '', true);
reset role;

-- ---------------------------------------------------------------------------
-- Report parity: the shared finalizer and get_my_report
-- ---------------------------------------------------------------------------
-- Identical scripted history for E1 and E2 in the Kuala Lumpur week of
-- 2026-11-02: one on-time completion, one late completion and one overdue task.
alter table public.tasks disable trigger user;
insert into public.tasks (id, owner_id, title, status, due_at, completed_at, revision)
select (lpad(o::text, 8, '0') || '-0000-4000-8000-00000000000' || t)::uuid, pg_temp.id(o), 'Task ' || t,
  case t when 3 then 'pending' else 'completed' end,
  pg_temp.kl(case t when 1 then '2026-11-04 12:00' when 2 then '2026-11-03 09:00' else '2026-11-05 12:00' end),
  case t when 3 then null else pg_temp.kl('2026-11-04 10:00') end,
  case t when 3 then 1 else 2 end
from generate_series(1, 2) o, generate_series(1, 3) t;
insert into public.task_history (owner_id, task_id, revision, occurred_at, event_kind, previous_status,
  status, priority, due_at, completed_at)
select t.owner_id, t.id, 1, pg_temp.kl('2026-10-20 09:00'), 'created', null, 'pending', 2, t.due_at, null
from public.tasks t where t.owner_id in (pg_temp.id(1), pg_temp.id(2))
union all
select t.owner_id, t.id, 2, t.completed_at, 'status_changed', 'pending', 'completed', 2, t.due_at, t.completed_at
from public.tasks t where t.owner_id in (pg_temp.id(1), pg_temp.id(2)) and t.status = 'completed';
set constraints all immediate;
alter table public.tasks enable trigger user;

-- E1 through the scheduler's finalizer.
do $$
declare
  stored public.weekly_reports := unitools_private.finalize_report_for(pg_temp.id(1), pg_temp.kl('2026-11-05 12:00'));
begin
  assert stored.period_start = pg_temp.kl('2026-11-02 00:00') and stored.period_end = pg_temp.kl('2026-11-09 00:00');
  assert stored.metrics->>'completed_activity' = '2' and stored.metrics->>'due' = '3'
    and stored.metrics->>'due_completed' = '2' and stored.metrics->>'due_on_time' = '1'
    and stored.metrics->>'completion_rate' = '0.6667' and stored.metrics->>'on_time_rate' = '0.3333'
    and stored.metrics->>'overdue_at_cutoff' = '1', stored.metrics::text;
  -- A second finalization returns the same snapshot.
  assert (unitools_private.finalize_report_for(pg_temp.id(1), pg_temp.kl('2026-11-08 23:00'))).id = stored.id;
end $$;
-- Invalid, current and inactive requests are refused.
select pg_temp.expect($s$select unitools_private.finalize_report_for(pg_temp.id(1), now())$s$, '22023');
select pg_temp.expect($s$select unitools_private.finalize_report_for(pg_temp.id(1), null)$s$, '22023');
select pg_temp.expect($s$select unitools_private.finalize_report_for(pg_temp.id(1), 'infinity')$s$, '22023');
select pg_temp.expect($s$select unitools_private.finalize_report_for(null, pg_temp.kl('2026-11-05 12:00'))$s$, '22023');
select pg_temp.expect(
  $s$select unitools_private.finalize_report_for('0e3a0000-0000-4000-8000-0000000000ff', pg_temp.kl('2026-11-05 12:00'))$s$,
  '42501');

-- E2 through the student's own request; E1 reads the scheduler's snapshot.
create temp table parity (owner integer primary key, report jsonb);
grant all on parity to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub', '0e3a0000-0000-4000-8000-000000000002', true);
insert into parity values (2, public.get_my_report(pg_temp.kl('2026-11-05 12:00')));
select set_config('request.jwt.claim.sub', '0e3a0000-0000-4000-8000-000000000001', true);
insert into parity values (1, public.get_my_report(pg_temp.kl('2026-11-05 12:00')));
select set_config('request.jwt.claim.sub', '', true);
reset role;
do $$
declare
  one jsonb := (select report from parity where owner = 1);
  two jsonb := (select report from parity where owner = 2);
begin
  assert one->>'status' = 'final' and two->>'status' = 'final';
  -- Identical history gives identical metrics through either path.
  assert one->'metrics' = two->'metrics';
  assert one - 'finalized_at' = two - 'finalized_at';
  -- The student sees exactly the snapshot the scheduler stored.
  assert one = unitools_private.report_json(
    (select r from public.weekly_reports r where r.owner_id = pg_temp.id(1)));
  -- And a recomputation agrees with it.
  assert one->'metrics' = unitools_private.period_metrics(pg_temp.id(1), pg_temp.kl('2026-11-02 00:00'),
    pg_temp.kl('2026-11-09 00:00'), pg_temp.kl('2026-11-09 00:00'), 'Asia/Kuala_Lumpur');
end $$;

-- ---------------------------------------------------------------------------
-- Scheduling windows and timezones (week ending Monday 2026-11-09)
-- ---------------------------------------------------------------------------
do $$
declare
  e1 uuid := pg_temp.id(1);
  d public.email_deliveries;
  stored public.weekly_reports;
begin
  -- Kuala Lumpur: 08:00 local inclusive, closed 24 hours later.
  assert unitools_private.schedule_report_email(e1, pg_temp.kl('2026-11-09 07:59:59')) is null;
  assert unitools_private.schedule_report_email(e1, pg_temp.kl('2026-11-10 08:00')) is null;
  assert unitools_private.schedule_report_email(e1, pg_temp.kl('2026-11-09 08:00')) is not null;
  assert unitools_private.schedule_report_email(e1, pg_temp.kl('2026-11-10 07:59:59')) is null, 'scheduled twice';
  d := pg_temp.delivery(e1);
  stored := (select r from public.weekly_reports r where r.owner_id = e1);
  assert d.report_id = stored.id and d.status = 'scheduled' and d.attempts = 0;
  assert d.scheduled_for = pg_temp.kl('2026-11-09 08:00') and d.next_attempt_at = d.scheduled_for
    and d.deadline = d.scheduled_for + interval '24 hours';
  assert d.recipient_hash = unitools_private.recipient_hash('email-1@example.com');
  -- Totals only: no subject names, task text or metrics breakdowns.
  assert (select array_agg(k order by k) from jsonb_object_keys(d.payload) k) = array[
    'completed_activity', 'completion_rate', 'due', 'due_completed', 'due_on_time', 'local_end_date',
    'local_start_date', 'on_time_rate', 'overdue_at_cutoff', 'period_end', 'period_start',
    'reporting_timezone', 'version'], d.payload::text;
  assert d.payload->>'due' = '3' and d.payload->>'completion_rate' = '0.6667'
    and d.payload->>'local_start_date' = '2026-11-02' and d.payload->>'local_end_date' = '2026-11-08';

  -- New York, after daylight saving ends on 2026-11-01: 08:00 EST is 13:00 UTC.
  assert unitools_private.schedule_report_email(pg_temp.id(3), '2026-11-09 12:59:59+00') is null;
  assert unitools_private.schedule_report_email(pg_temp.id(3), '2026-11-09 13:00+00') is not null;
  assert (pg_temp.delivery(pg_temp.id(3))).scheduled_for = '2026-11-09 13:00+00';
  -- And during daylight saving, 08:00 EDT is 12:00 UTC.
  assert unitools_private.email_target(unitools_private.local_day_start('2026-03-09', 'America/New_York'),
    'America/New_York') = '2026-03-09 12:00+00';
  -- Kolkata's half-hour offset: 08:00 IST is 02:30 UTC.
  assert unitools_private.schedule_report_email(pg_temp.id(4), '2026-11-09 02:29:59+00') is null;
  assert unitools_private.schedule_report_email(pg_temp.id(4), '2026-11-09 02:30+00') is not null;
  assert (pg_temp.delivery(pg_temp.id(4))).scheduled_for = '2026-11-09 02:30+00';
  -- A timezone change: the Kuala Lumpur week ends at 16:00 London time, and
  -- its email waits for 08:00 the next morning in London.
  assert unitools_private.schedule_report_email(pg_temp.id(5), '2026-11-09 07:59+00') is null;
  assert unitools_private.schedule_report_email(pg_temp.id(5), '2026-11-09 08:00+00') is not null;
  d := pg_temp.delivery(pg_temp.id(5));
  stored := (select r from public.weekly_reports r where r.id = d.report_id);
  assert d.scheduled_for = '2026-11-09 08:00+00';
  assert stored.period_start = pg_temp.kl('2026-11-02 00:00') and stored.period_end = pg_temp.kl('2026-11-09 00:00')
    and stored.reporting_timezone = 'Asia/Kuala_Lumpur';

  -- No consent, an unconfirmed address, or a period before the account: nothing.
  assert unitools_private.schedule_report_email(pg_temp.id(6), pg_temp.kl('2026-11-09 08:00')) is null;
  assert unitools_private.schedule_report_email(pg_temp.id(7), pg_temp.kl('2026-11-09 08:00')) is null;
  assert unitools_private.schedule_report_email(pg_temp.id(8), pg_temp.kl('2026-11-09 08:00')) is null;
  assert not exists (select 1 from public.email_deliveries
    where owner_id in (pg_temp.id(6), pg_temp.id(7), pg_temp.id(8)));
  assert not exists (select 1 from public.weekly_reports where owner_id in (pg_temp.id(6), pg_temp.id(7)));
end $$;

-- ---------------------------------------------------------------------------
-- Sender runs and the full happy path (E1)
-- ---------------------------------------------------------------------------
do $$
declare
  at timestamptz := pg_temp.kl('2026-11-09 08:05');
  token text := unitools_private.issue_report_email_run(at);
  old_token text := unitools_private.issue_report_email_run(at - interval '10 minutes');
  c record;
  d public.email_deliveries;
  unsubscribe text := encode(sha256('e1-unsubscribe'::bytea), 'hex');
begin
  -- No processing without a valid, unexpired, unused run token.
  begin
    perform unitools_private.claim_report_emails_at('not-a-token', 5, at);
    raise exception 'unknown token accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform unitools_private.claim_report_emails_at(old_token, 5, at);
    raise exception 'expired token accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform unitools_private.claim_report_emails_at(token, 0, at);
    raise exception 'zero batch accepted';
  exception when invalid_parameter_value then null;
  end;
  -- Only E1 is due at 08:05 in Kuala Lumpur.
  select * into strict c from unitools_private.claim_report_emails_at(token, 25, at);
  d := pg_temp.delivery(pg_temp.id(1));
  assert c.delivery_id = d.id and c.idempotency_key = d.id::text and c.attempt = 1;
  assert c.recipient = 'email-1@example.com' and c.payload = d.payload and c.request_sha256 is null;
  assert d.status = 'claimed' and d.lease_token = c.lease_token and d.lease_expires_at = at + interval '5 minutes';
  -- A run token works once.
  begin
    perform unitools_private.claim_report_emails_at(token, 5, at);
    raise exception 'token reused';
  exception when insufficient_privilege then null;
  end;

  assert not unitools_private.prepare_report_email_at(d.id, gen_random_uuid(), pg_temp.h('r1'), pg_temp.h(unsubscribe), at);
  assert not unitools_private.prepare_report_email_at(d.id, null, pg_temp.h('r1'), pg_temp.h(unsubscribe), at);
  begin
    perform unitools_private.prepare_report_email_at(d.id, c.lease_token, '\x00'::bytea, pg_temp.h(unsubscribe), at);
    raise exception 'short hash accepted';
  exception when invalid_parameter_value then null;
  end;
  assert unitools_private.prepare_report_email_at(d.id, c.lease_token, pg_temp.h('r1'), pg_temp.h(unsubscribe), at);
  assert unitools_private.prepare_report_email_at(d.id, c.lease_token, pg_temp.h('r1'), pg_temp.h(unsubscribe), at);
  d := pg_temp.delivery(pg_temp.id(1));
  assert d.request_sha256 = pg_temp.h('r1') and d.unsubscribe_token_hash = pg_temp.h(unsubscribe);
  assert exists (select 1 from unitools_private.email_unsubscribe_tokens t
    where t.token_hash = pg_temp.h(unsubscribe) and t.owner_id = pg_temp.id(1) and t.delivery_id = d.id
      and t.expires_at = at + interval '365 days');

  begin
    perform unitools_private.complete_report_email_at(d.id, c.lease_token, 'accepted', null, at);
    raise exception 'accepted without a message id';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform unitools_private.complete_report_email_at(d.id, c.lease_token, 'sent', 'x', at);
    raise exception 'unknown outcome accepted';
  exception when invalid_parameter_value then null;
  end;
  assert not unitools_private.complete_report_email_at(d.id, gen_random_uuid(), 'accepted', 'msg-e1', at);
  assert unitools_private.complete_report_email_at(d.id, c.lease_token, 'accepted', 'msg-e1', at + interval '1 second');
  d := pg_temp.delivery(pg_temp.id(1));
  -- Accepted by the provider is not delivered.
  assert d.status = 'accepted' and d.accepted_at = at + interval '1 second' and d.delivered_at is null
    and d.provider_message_id = 'msg-e1' and d.lease_token is null;
  assert not unitools_private.complete_report_email_at(d.id, c.lease_token, 'accepted', 'msg-e1', at);
  assert not unitools_private.record_report_email_event_at('msg-unknown', 'delivered', at);
  assert unitools_private.record_report_email_event_at('msg-e1', 'delivered', at + interval '1 minute');
  assert (pg_temp.delivery(pg_temp.id(1))).status = 'delivered'
    and (pg_temp.delivery(pg_temp.id(1))).delivered_at = at + interval '1 minute';
  assert not unitools_private.record_report_email_event_at('msg-e1', 'delivered', at);
  assert unitools_private.record_report_email_event_at('msg-e1', 'bounced', at + interval '2 minutes');
  assert (pg_temp.delivery(pg_temp.id(1))).status = 'bounced';
  begin
    perform unitools_private.record_report_email_event_at('msg-e1', 'opened', at);
    raise exception 'unknown event accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- Delivery records are immutable apart from forward status changes.
select pg_temp.expect($s$update public.email_deliveries set payload = '{}' where owner_id = pg_temp.id(1)$s$, '42501');
select pg_temp.expect($s$update public.email_deliveries set request_sha256 = pg_temp.h('other') where owner_id = pg_temp.id(1)$s$, '42501');
select pg_temp.expect($s$update public.email_deliveries set recipient_hash = pg_temp.h('x') where owner_id = pg_temp.id(1)$s$, '42501');
select pg_temp.expect($s$update public.email_deliveries set status = 'accepted' where owner_id = pg_temp.id(1)$s$, '55000');
select pg_temp.expect($s$update public.email_deliveries set uncertain = true where owner_id = pg_temp.id(3)$s$, '23514');

-- The remaining emails for this week are past their window.
do $$ begin
  assert unitools_private.expire_report_emails(pg_temp.kl('2026-11-11 00:00')) = 3;
  assert (select array_agg(status order by status) from public.email_deliveries
    where owner_id in (pg_temp.id(3), pg_temp.id(4), pg_temp.id(5))) = array['expired', 'expired', 'expired'];
  assert (select bool_and(status_reason = 'window_closed') from public.email_deliveries
    where owner_id in (pg_temp.id(3), pg_temp.id(4), pg_temp.id(5)));
end $$;

-- The scheduler pass finalizes and queues for every opted-in owner in window.
do $$
declare
  pass jsonb;
begin
  update public.profiles set weekly_email_enabled = true where user_id = pg_temp.id(2);
  pass := unitools_private.run_report_email_scheduler(pg_temp.kl('2026-11-09 08:30'));
  -- Only E2 is newly due: E1 already has its email and the others are outside
  -- their windows at that instant.
  assert pass = '{"scheduled": 1, "failed": 0, "closed": 0, "due": true}'::jsonb, pass::text;
  assert (pg_temp.delivery(pg_temp.id(2))).status = 'scheduled';
  assert unitools_private.expire_report_emails(pg_temp.kl('2026-11-11 00:00')) = 1;
end $$;

-- ---------------------------------------------------------------------------
-- Provider outcomes and retries (E2, week ending 2026-11-16)
-- ---------------------------------------------------------------------------
do $$
declare
  e2 uuid := pg_temp.id(2);
  t timestamptz := pg_temp.kl('2026-11-16 08:01');
  c record;
  d public.email_deliveries;
  u bytea := pg_temp.h('e2-unsubscribe-token-0000000000000000');
begin
  assert unitools_private.schedule_report_email(e2, t) is not null;
  -- A rate limit rejected the request, so the outcome is certain.
  select * into strict c from pg_temp.claim(t);
  assert unitools_private.prepare_report_email_at(c.delivery_id, c.lease_token, pg_temp.h('r2'), u, t);
  assert unitools_private.complete_report_email_at(c.delivery_id, c.lease_token, 'rate_limited', null, t);
  d := pg_temp.delivery(e2);
  assert d.status = 'retry_wait' and not d.uncertain and d.next_attempt_at = t + interval '5 minutes';
  assert not exists (select 1 from pg_temp.claim(t + interval '4 minutes'));
  -- A timeout may have sent it: retries continue under the same key.
  select * into strict c from pg_temp.claim(t + interval '5 minutes');
  assert c.attempt = 2 and c.idempotency_key = d.id::text and c.request_sha256 = pg_temp.h('r2');
  assert unitools_private.prepare_report_email_at(c.delivery_id, c.lease_token, pg_temp.h('r2'), u, t + interval '5 minutes');
  assert unitools_private.complete_report_email_at(c.delivery_id, c.lease_token, 'uncertain', null, t + interval '5 minutes');
  d := pg_temp.delivery(e2);
  assert d.status = 'retry_wait' and d.uncertain and d.next_attempt_at = t + interval '20 minutes';
  -- Another request with the key is still in flight: retry shortly, not a failure.
  select * into strict c from pg_temp.claim(t + interval '20 minutes');
  assert unitools_private.complete_report_email_at(c.delivery_id, c.lease_token, 'concurrent_request', null, t + interval '20 minutes');
  d := pg_temp.delivery(e2);
  assert d.status = 'retry_wait' and d.uncertain and d.next_attempt_at = t + interval '21 minutes';
  -- The key was used with a different request: never retried.
  select * into strict c from pg_temp.claim(t + interval '21 minutes');
  assert c.attempt = 4;
  assert unitools_private.complete_report_email_at(c.delivery_id, c.lease_token, 'idempotency_mismatch', null, t + interval '21 minutes');
  d := pg_temp.delivery(e2);
  assert d.status = 'failed' and d.status_reason = 'idempotency_mismatch' and d.attempts = 4;
  assert not exists (select 1 from pg_temp.claim(t + interval '3 hours'));
end $$;

-- ---------------------------------------------------------------------------
-- Uncertain sends stay inside the idempotency window (E4, Kolkata, 2026-11-23)
-- ---------------------------------------------------------------------------
do $$
declare
  e4 uuid := pg_temp.id(4);
  target timestamptz := '2026-11-23 02:30+00';
  c record;
  d public.email_deliveries;
begin
  assert unitools_private.schedule_report_email(e4, target + interval '10 minutes') is not null;
  select * into strict c from pg_temp.claim(target + interval '10 minutes');
  assert unitools_private.complete_report_email_at(c.delivery_id, c.lease_token, 'uncertain', null, target + interval '10 minutes');
  -- 23 hours after the first attempt the email is still inside its 24-hour
  -- delivery window, but a retry could fall outside the provider's key
  -- retention, so it is closed as unconfirmed instead of resent.
  assert not exists (select 1 from pg_temp.claim(target + interval '23 hours 10 minutes'));
  d := pg_temp.delivery(e4);
  assert d.status = 'unconfirmed' and d.status_reason = 'window_closed' and d.attempts = 1
    and target + interval '23 hours 10 minutes' < d.deadline;
end $$;

-- ---------------------------------------------------------------------------
-- Certain failures may retry until the deadline (E5, London, 2026-11-30)
-- ---------------------------------------------------------------------------
do $$
declare
  e5 uuid := pg_temp.id(5);
  target timestamptz := '2026-11-30 08:00+00';
  c record;
  d public.email_deliveries;
begin
  assert unitools_private.schedule_report_email(e5, target) is not null;
  select * into strict c from pg_temp.claim(target + interval '10 minutes');
  assert unitools_private.complete_report_email_at(c.delivery_id, c.lease_token, 'rate_limited', null, target + interval '10 minutes');
  -- Nothing reached the provider, so the email may be tried after 23 hours.
  select * into strict c from pg_temp.claim(target + interval '23 hours 30 minutes');
  assert c.attempt = 2;
  assert unitools_private.complete_report_email_at(c.delivery_id, c.lease_token, 'rate_limited', null, target + interval '23 hours 30 minutes');
  assert (pg_temp.delivery(e5)).next_attempt_at = target + interval '23 hours 45 minutes';
  select * into strict c from pg_temp.claim(target + interval '23 hours 45 minutes');
  assert c.attempt = 3;
  -- The next backoff would pass the deadline, so the email fails.
  assert unitools_private.complete_report_email_at(c.delivery_id, c.lease_token, 'rate_limited', null, target + interval '23 hours 45 minutes');
  d := pg_temp.delivery(e5);
  assert d.status = 'failed' and d.status_reason = 'window_closed' and not d.uncertain;
end $$;

-- ---------------------------------------------------------------------------
-- Stale leases and changed recipients (E3, New York, 2026-12-07)
-- ---------------------------------------------------------------------------
do $$
declare
  e3 uuid := pg_temp.id(3);
  target timestamptz := '2026-12-07 13:00+00';
  first record;
  second record;
  d public.email_deliveries;
  u bytea := pg_temp.h('e3-unsubscribe-token-0000000000000000');
begin
  -- Case alone does not change the recipient.
  assert unitools_private.recipient_hash('Email-3@Example.com') = unitools_private.recipient_hash('email-3@example.com');
  assert unitools_private.schedule_report_email(e3, target) is not null;
  select * into strict first from pg_temp.claim(target + interval '1 minute');
  assert unitools_private.prepare_report_email_at(first.delivery_id, first.lease_token, pg_temp.h('r3'), u, target + interval '1 minute');
  -- The sender stops before reporting. Its lease expires after five minutes.
  assert not exists (select 1 from pg_temp.claim(target + interval '5 minutes'));
  select * into strict second from pg_temp.claim(target + interval '7 minutes');
  d := pg_temp.delivery(e3);
  assert second.delivery_id = first.delivery_id and second.lease_token <> first.lease_token
    and second.attempt = 2 and d.uncertain and second.request_sha256 = pg_temp.h('r3');
  -- The first sender's late result and preparation are ignored.
  assert not unitools_private.complete_report_email_at(first.delivery_id, first.lease_token, 'accepted', 'msg-late', target + interval '7 minutes');
  assert not unitools_private.prepare_report_email_at(first.delivery_id, first.lease_token, pg_temp.h('r3'), u, target + interval '7 minutes');
  assert unitools_private.complete_report_email_at(second.delivery_id, second.lease_token, 'uncertain', null, target + interval '7 minutes');
  -- The student changes address. The uncertain email is never sent to the new one.
  update auth.users set email = 'email-3-new@example.com' where id = e3;
  assert not exists (select 1 from pg_temp.claim(target + interval '30 minutes'));
  d := pg_temp.delivery(e3);
  assert d.status = 'cancelled' and d.status_reason = 'recipient_changed' and d.attempts = 2 and d.uncertain;
  update auth.users set email = 'email-3@example.com' where id = e3;
end $$;

-- ---------------------------------------------------------------------------
-- Bounded attempts (E9, Kuala Lumpur, 2026-12-14)
-- ---------------------------------------------------------------------------
do $$
declare
  e9 uuid := pg_temp.id(9);
  t timestamptz := pg_temp.kl('2026-12-14 08:01');
  c record;
  gaps interval[] := array[interval '0', interval '5 minutes', interval '15 minutes', interval '45 minutes', interval '90 minutes'];
  i integer;
  d public.email_deliveries;
begin
  update public.profiles set weekly_email_enabled = true where user_id = e9;
  assert unitools_private.schedule_report_email(e9, t) is not null;
  for i in 1..5 loop
    t := t + gaps[i];
    select * into strict c from pg_temp.claim(t);
    assert c.attempt = i;
    assert unitools_private.complete_report_email_at(c.delivery_id, c.lease_token, 'rate_limited', null, t);
  end loop;
  d := pg_temp.delivery(e9);
  assert d.status = 'failed' and d.status_reason = 'attempts_exhausted' and d.attempts = 5;
  assert not exists (select 1 from pg_temp.claim(t + interval '1 day'));
end $$;

-- ---------------------------------------------------------------------------
-- Consent withdrawal, deactivation and unconfirmed addresses
-- ---------------------------------------------------------------------------
-- E10 (2026-10-12): withdraws consent after the email was claimed. The check
-- before the provider call cancels it.
do $$
declare
  t timestamptz := pg_temp.kl('2026-10-12 08:05');
  c record;
begin
  update public.profiles set weekly_email_enabled = true where user_id = pg_temp.id(10);
  assert unitools_private.schedule_report_email(pg_temp.id(10), t) is not null;
  select * into strict c from pg_temp.claim(t);
  update public.profiles set weekly_email_enabled = false where user_id = pg_temp.id(10);
  assert (pg_temp.delivery(pg_temp.id(10))).status = 'claimed';
  assert not unitools_private.prepare_report_email_at(c.delivery_id, c.lease_token, pg_temp.h('r10'),
    pg_temp.h('e10-unsubscribe-token-000000000000000'), t);
  assert (pg_temp.delivery(pg_temp.id(10))).status = 'cancelled'
    and (pg_temp.delivery(pg_temp.id(10))).status_reason = 'consent_withdrawn';
  assert not exists (select 1 from unitools_private.email_unsubscribe_tokens where owner_id = pg_temp.id(10));
end $$;
-- E11 and E12 (2026-10-19): deactivation cancels a queued email; an address
-- that loses confirmation cancels at claim.
do $$
declare
  t timestamptz := pg_temp.kl('2026-10-19 08:05');
begin
  update public.profiles set weekly_email_enabled = true where user_id in (pg_temp.id(11), pg_temp.id(12));
  assert unitools_private.schedule_report_email(pg_temp.id(11), t) is not null;
  assert unitools_private.schedule_report_email(pg_temp.id(12), t) is not null;
  update public.profiles set deletion_requested_at = now() where user_id = pg_temp.id(11);
  assert (pg_temp.delivery(pg_temp.id(11))).status = 'cancelled'
    and (pg_temp.delivery(pg_temp.id(11))).status_reason = 'account_inactive';
  update auth.users set email_confirmed_at = null where id = pg_temp.id(12);
  assert not exists (select 1 from pg_temp.claim(t));
  assert (pg_temp.delivery(pg_temp.id(12))).status = 'cancelled'
    and (pg_temp.delivery(pg_temp.id(12))).status_reason = 'recipient_unconfirmed';
  -- A deactivated account is never scheduled again.
  assert unitools_private.schedule_report_email(pg_temp.id(11), pg_temp.kl('2026-10-26 08:05')) is null;
end $$;
-- E13 (2026-10-26): a retry whose request differs from the first is refused
-- before the provider call.
do $$
declare
  t timestamptz := pg_temp.kl('2026-10-26 08:05');
  u bytea := pg_temp.h('e13-unsubscribe-token-00000000000000');
  c record;
begin
  update public.profiles set weekly_email_enabled = true where user_id = pg_temp.id(13);
  assert unitools_private.schedule_report_email(pg_temp.id(13), t) is not null;
  select * into strict c from pg_temp.claim(t);
  assert unitools_private.prepare_report_email_at(c.delivery_id, c.lease_token, pg_temp.h('r13'), u, t);
  assert unitools_private.complete_report_email_at(c.delivery_id, c.lease_token, 'uncertain', null, t);
  select * into strict c from pg_temp.claim(t + interval '5 minutes');
  assert not unitools_private.prepare_report_email_at(c.delivery_id, c.lease_token, pg_temp.h('r13-changed'), u, t + interval '5 minutes');
  assert (pg_temp.delivery(pg_temp.id(13))).status = 'failed'
    and (pg_temp.delivery(pg_temp.id(13))).status_reason = 'request_changed';
end $$;
-- E6 (2026-11-02): a student who opts in and then out cancels the queued email.
do $$
declare
  t timestamptz := pg_temp.kl('2026-11-02 08:05');
begin
  update public.profiles set weekly_email_enabled = true where user_id = pg_temp.id(6);
  assert unitools_private.schedule_report_email(pg_temp.id(6), t) is not null;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub', '0e3a0000-0000-4000-8000-000000000006', true);
update public.profiles set weekly_email_enabled = false;
select set_config('request.jwt.claim.sub', '', true);
reset role;
do $$ begin
  assert (pg_temp.delivery(pg_temp.id(6))).status = 'cancelled'
    and (pg_temp.delivery(pg_temp.id(6))).status_reason = 'consent_withdrawn';
  -- Opting back in does not requeue a cancelled week.
  update public.profiles set weekly_email_enabled = true where user_id = pg_temp.id(6);
  assert unitools_private.schedule_report_email(pg_temp.id(6), pg_temp.kl('2026-11-02 09:00')) is null;
  update public.profiles set weekly_email_enabled = false where user_id = pg_temp.id(6);
end $$;

-- ---------------------------------------------------------------------------
-- Student-readable status and permissions
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', '0e3a0000-0000-4000-8000-000000000001', true);
do $$ begin
  assert (select count(*) from public.email_deliveries) = 1;
  assert (select status from public.email_deliveries) = 'bounced';
  assert (select scheduled_for from public.email_deliveries) = pg_temp.kl('2026-11-09 08:00');
end $$;
select pg_temp.expect($s$select lease_token from public.email_deliveries$s$, '42501');
select pg_temp.expect($s$select recipient_hash from public.email_deliveries$s$, '42501');
select pg_temp.expect($s$select payload from public.email_deliveries$s$, '42501');
select pg_temp.expect($s$select provider_message_id from public.email_deliveries$s$, '42501');
select pg_temp.expect($s$select status_reason from public.email_deliveries$s$, '42501');
select pg_temp.expect($s$update public.email_deliveries set status = 'cancelled'$s$, '42501');
select pg_temp.expect($s$delete from public.email_deliveries$s$, '42501');
select pg_temp.expect($s$insert into public.email_deliveries (owner_id, report_id, payload, recipient_hash, scheduled_for, deadline)
  values (auth.uid(), gen_random_uuid(), '{}', '\x00', now(), now() + interval '24 hours')$s$, '42501');
select pg_temp.expect($s$select * from public.claim_report_emails('x')$s$, '42501');
select pg_temp.expect($s$select public.complete_report_email(gen_random_uuid(), gen_random_uuid(), 'accepted', 'm')$s$, '42501');
select pg_temp.expect($s$select unitools_private.run_report_email_scheduler()$s$, '42501');
select pg_temp.expect($s$select * from unitools_private.email_unsubscribe_tokens$s$, '42501');
select set_config('request.jwt.claim.sub', '', true);
reset role;
set local role anon;
select pg_temp.expect($s$select id from public.email_deliveries$s$, '42501');
select pg_temp.expect($s$select * from public.claim_report_emails('x')$s$, '42501');
select pg_temp.expect($s$select public.record_report_email_event('m', 'delivered')$s$, '42501');
-- Unknown or malformed unsubscribe tokens do nothing and reveal nothing.
select public.unsubscribe_report_emails(repeat('0', 64));
select public.unsubscribe_report_emails('short');
select public.unsubscribe_report_emails(null);
reset role;
set local role service_role;
-- The sender key reaches only the protocol functions, not the tables.
select pg_temp.expect($s$select id from public.email_deliveries$s$, '42501');
select pg_temp.expect($s$select * from unitools_private.email_delivery_runs$s$, '42501');
select pg_temp.expect($s$select unitools_private.issue_report_email_run()$s$, '42501');
select pg_temp.expect($s$select unitools_private.finalize_report_for(gen_random_uuid(), now())$s$, '42501');
select pg_temp.expect($s$select * from public.claim_report_emails('not-a-token')$s$, '42501');
reset role;
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as fn, p.proconfig, p.prosecdef
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname in ('claim_report_emails', 'prepare_report_email',
        'complete_report_email', 'record_report_email_event', 'unsubscribe_report_emails', 'get_my_report'))
      or (n.nspname = 'unitools_private' and p.proname in ('track_email_consent', 'lock_profile', 'report_at',
        'finalize_report_for', 'guard_email_delivery', 'cancel_queued_emails', 'email_hash', 'recipient_hash',
        'random_token', 'attempt_cutoff', 'closing_status', 'email_blocker', 'email_payload', 'email_target',
        'schedule_report_email', 'expire_report_emails', 'run_report_email_scheduler', 'issue_report_email_run',
        'claim_report_emails_at', 'prepare_report_email_at', 'complete_report_email_at',
        'record_report_email_event_at', 'purge_report_emails'))
  loop
    assert f.proconfig = array['search_path=""'], f.fn::text;
    assert not has_function_privilege('anon', f.fn, 'execute')
      or f.fn::text = 'unsubscribe_report_emails(text)', f.fn::text;
    assert not has_function_privilege('authenticated', f.fn, 'execute')
      or f.fn::text in ('unsubscribe_report_emails(text)', 'get_my_report(timestamp with time zone)'), f.fn::text;
    -- Local images grant service_role every public function by default;
    -- get_my_report still refuses any caller without a user identity.
    assert not has_function_privilege('service_role', f.fn, 'execute') or f.fn::text in (
      'get_my_report(timestamp with time zone)', 'claim_report_emails(text,integer)', 'prepare_report_email(uuid,uuid,bytea,bytea)',
      'complete_report_email(uuid,uuid,text,text)', 'record_report_email_event(text,text)',
      'unsubscribe_report_emails(text)'), f.fn::text;
  end loop;
  -- Only the entry points run with the owner's rights.
  assert (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and p.proname in ('claim_report_emails', 'prepare_report_email',
      'complete_report_email', 'record_report_email_event', 'unsubscribe_report_emails')) = 5;
  assert has_function_privilege('service_role', 'public.claim_report_emails(text,integer)', 'execute');
  assert not has_table_privilege('service_role', 'public.email_deliveries', 'select');
  assert not has_table_privilege('service_role', 'unitools_private.email_unsubscribe_tokens', 'select');
  assert not has_schema_privilege('anon', 'unitools_private', 'usage');
end $$;

-- ---------------------------------------------------------------------------
-- Unsubscribe by token, retention cleanup and no requeue
-- ---------------------------------------------------------------------------
do $$
declare
  e1 uuid := pg_temp.id(1);
  unsubscribe text := encode(sha256('e1-unsubscribe'::bytea), 'hex');
  later timestamptz := now() + interval '91 days';
  queued uuid;
begin
  -- E14 has an email still queued for the week ending 2026-12-14.
  update public.profiles set weekly_email_enabled = true where user_id = pg_temp.id(14);
  assert unitools_private.schedule_report_email(pg_temp.id(14), pg_temp.kl('2026-12-14 08:01')) is not null;
  queued := (pg_temp.delivery(pg_temp.id(14))).id;
  -- 91 days later, finished records go; the queued one and the tokens stay.
  assert unitools_private.purge_report_emails(later) = 15, (select count(*) from public.email_deliveries)::text;
  assert (select count(*) from public.email_deliveries) = 1 and (pg_temp.delivery(pg_temp.id(14))).id = queued;
  assert (select count(*) from unitools_private.email_delivery_tombstones) = 15;
  assert exists (select 1 from unitools_private.email_unsubscribe_tokens where owner_id = e1);
  assert not exists (select 1 from unitools_private.email_delivery_runs);
  -- Running the scheduler again inside the old window cannot requeue the report.
  assert unitools_private.schedule_report_email(e1, pg_temp.kl('2026-11-09 08:00')) is null;
  assert not exists (select 1 from public.email_deliveries where owner_id = e1);
end $$;
-- The old email's unsubscribe token still works after its record is gone.
set local role anon;
select public.unsubscribe_report_emails(encode(sha256('e1-unsubscribe'::bytea), 'hex'));
reset role;
do $$ begin
  assert (select not weekly_email_enabled and weekly_email_consented_at is null
    from public.profiles where user_id = pg_temp.id(1));
  assert (select last_used_at is not null from unitools_private.email_unsubscribe_tokens
    where owner_id = pg_temp.id(1));
  -- Tokens past their year are removed by cleanup.
  assert unitools_private.purge_report_emails(now() + interval '2 years') = 0;
  assert not exists (select 1 from unitools_private.email_unsubscribe_tokens);
end $$;

-- ---------------------------------------------------------------------------
-- Account deletion
-- ---------------------------------------------------------------------------
delete from auth.users where id in (pg_temp.id(1), pg_temp.id(14), pg_temp.id(13));
do $$ begin
  assert not exists (select 1 from public.email_deliveries
    where owner_id in (pg_temp.id(1), pg_temp.id(14), pg_temp.id(13)));
  assert not exists (select 1 from unitools_private.email_delivery_tombstones
    where owner_id in (pg_temp.id(1), pg_temp.id(14), pg_temp.id(13)));
  assert not exists (select 1 from public.weekly_reports where owner_id = pg_temp.id(1));
end $$;

rollback;
