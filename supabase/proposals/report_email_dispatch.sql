-- PROPOSAL for M4-03E2. Not a migration: it lives outside supabase/migrations
-- so no CLI command applies it. It needs engineering approval and owner
-- authorization before it becomes a migration, and hosted activation (the
-- cron job and the sender URL) is a separate, later step. See
-- supabase/README.md, "M4-03E1 weekly email sender".
--
-- Adds the Supabase Cron dispatcher for weekly report emails. Every 15
-- minutes the job runs one scheduler pass (finalize and queue due reports,
-- close expired deliveries), purges records past retention and, only when
-- work is due, issues a single-use run token and posts it to the
-- send-report-emails Edge Function through pg_net. The token is the only
-- credential that travels: no Supabase key, provider key or other long-lived
-- secret is sent through pg_net or stored here.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- Where the sender runs. One row, written by the owner at activation, so the
-- project URL never appears in the repository. No client role can read it.
create table unitools_private.email_dispatch_settings (
  singleton boolean primary key default true check (singleton),
  sender_url text not null check (sender_url ~ '^https?://[^\s/@?#]+/[^\s?#]*$'),
  updated_at timestamptz not null default clock_timestamp()
);
revoke all on unitools_private.email_dispatch_settings from public, anon, authenticated, service_role;

-- One dispatcher pass. Returns the scheduler summary with the purge count and
-- the pg_net request id when a sender run was requested. Without a configured sender URL it still
-- schedules and closes, but requests nothing.
create function unitools_private.dispatch_report_emails(at timestamptz default clock_timestamp())
returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  pass jsonb;
  purged integer;
  target text;
  request bigint;
begin
  pass := unitools_private.run_report_email_scheduler(at);
  purged := unitools_private.purge_report_emails(at);
  select s.sender_url into target from unitools_private.email_dispatch_settings s;
  if target is not null and (pass->>'due')::boolean then
    -- pg_net sends after this transaction commits, so the token row exists
    -- before the sender presents it. The sender stays within its lease and
    -- the platform's wall-clock limit; the timeout leaves room for both.
    select net.http_post(
      url := target,
      body := jsonb_build_object('run_token', unitools_private.issue_report_email_run(at)),
      headers := jsonb_build_object('Content-Type', 'application/json'),
      timeout_milliseconds := 150000
    ) into request;
  end if;
  return pass || jsonb_build_object('purged', purged, 'request_id', request);
end;
$$;
revoke all on function unitools_private.dispatch_report_emails(timestamptz)
  from public, anon, authenticated, service_role;

-- Activation (owner, hosted SQL editor, M4-03E2 only; not part of the migration):
--   insert into unitools_private.email_dispatch_settings (sender_url)
--     values ('https://<project-ref>.supabase.co/functions/v1/send-report-emails');
--   select cron.schedule('report-email-dispatch', '*/15 * * * *',
--     $$select unitools_private.dispatch_report_emails()$$);
-- Rollback:
--   select cron.unschedule('report-email-dispatch');
--   delete from unitools_private.email_dispatch_settings;
