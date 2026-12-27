#!/usr/bin/env bash
# Disposable FICTIONAL source database for testing anyweek-backup.ps1.
# Usage: test-fixture.sh up   -> prints the container and network names
#        test-fixture.sh down <container> <network>
# The container publishes no ports and sits on an internal Docker network, so
# only Docker (the Supabase CLI's dump container and docker exec) can reach it.
# Both carry a label unique to the run that made them: "down" and the cleanup
# after a failed "up" remove only resources with that label, then verify.
set -euo pipefail
IMAGE="public.ecr.aws/supabase/postgres:17.12.0.006"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"

# Removes the containers and networks labelled with one run's id, and checks.
remove_owned() {
  local label="anyweek.fixture.owner=$1" ids
  ids=$(docker ps -aq --filter "label=$label")
  [[ -z "$ids" ]] || docker rm -f -v $ids >/dev/null 2>&1 || true
  ids=$(docker network ls -q --filter "label=$label")
  [[ -z "$ids" ]] || docker network rm $ids >/dev/null 2>&1 || true
  [[ -z "$(docker ps -aq --filter "label=$label")$(docker network ls -q --filter "label=$label")" ]]
}

if [[ "${1:-}" == "down" ]]; then
  [[ "$2" =~ ^anyweek-fixture-src-([a-z0-9]+)$ && "$3" == "anyweek-fixture-net-${BASH_REMATCH[1]}" ]] || { echo "refusing names"; exit 2; }
  owner=$(docker inspect -f '{{index .Config.Labels "anyweek.fixture.owner"}}' "$2" 2>/dev/null || true)
  [[ "$owner" =~ ^[a-f0-9]{32}$ ]] || { echo "not a fixture container made by this script; left untouched"; exit 2; }
  remove_owned "$owner" || { echo "fixture cleanup FAILED"; exit 1; }
  echo "fixture removed and verified"; exit 0
fi

id=$(head -c 4 /dev/urandom | od -An -tx1 | tr -d ' \n')
owner=$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')
container="anyweek-fixture-src-$id"; network="anyweek-fixture-net-$id"
password=$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')
# A failed "up" removes whatever it had created, and only that.
trap 'status=$?; if [[ $status -ne 0 ]]; then remove_owned "$owner" && echo "fixture setup failed; its resources were removed" >&2 || echo "fixture setup failed; cleanup FAILED" >&2; fi' EXIT
docker network create --internal --label "anyweek.fixture.owner=$owner" "$network" >/dev/null
docker run -d --name "$container" --label "anyweek.fixture.owner=$owner" --network "$network" -e POSTGRES_PASSWORD="$password" "$IMAGE" >/dev/null
[[ -z "$(docker port "$container")" ]] || { echo "fixture publishes ports"; exit 1; }
for i in $(seq 1 90); do
  docker exec "$container" psql -U supabase_admin -d postgres -X -qAt -c "select 1" >/dev/null 2>&1 && break; sleep 2
done
sleep 3
admin() { docker exec -i "$container" psql -U supabase_admin -d postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
pg() { docker exec -i "$container" psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 "$@"; }

# Like a new Supabase project: the official Auth service (GoTrue, the version
# matching production's Auth migrations) applies its migrations, then exits.
# It runs once on the internal network; no Auth server stays up, no SMTP exists.
AUTH_IMAGE="public.ecr.aws/supabase/gotrue:v2.199.0"
admin -c "alter role supabase_auth_admin with password '$password';"
docker run --rm --label "anyweek.fixture.owner=$owner" --network "$network" -e GOTRUE_DB_DRIVER=postgres \
  -e "GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:$password@$container:5432/postgres" \
  -e API_EXTERNAL_URL=http://localhost -e GOTRUE_SITE_URL=http://localhost \
  -e GOTRUE_JWT_SECRET="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" \
  "$AUTH_IMAGE" gotrue migrate >/dev/null 2>&1
# An expired temporary CLI login role, like the one a password-less CLI run left
# on production. Backups must leave it out and restores must not recreate it.
admin -c "create role cli_login_postgres login valid until '2026-01-01'; grant postgres to cli_login_postgres;"
# Hosted default privileges, which are stricter than this image's: new tables in
# public give service_role only TRUNCATE, REFERENCES, TRIGGER and MAINTAIN, and
# new functions give the API roles nothing (production's privilege catalog, read
# on December 23, 2026). The migrations then grant exactly what they grant.
admin <<'SQL'
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant truncate, references, trigger, maintain on tables to service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;
SQL
# The migration history table, as the Supabase CLI creates it.
pg <<'SQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
SQL
for f in "$REPO"/supabase/migrations/*.sql; do
  base=$(basename "$f" .sql); version=${base%%_*}; name=${base#*_}
  pg < "$f"
  pg -c "insert into supabase_migrations.schema_migrations(version, name) values ('$version', '$name');"
done

# Supabase's own service tables, shaped like production's: Storage and Realtime
# tables that are empty except for each service's migration records. The backup
# leaves them out and must stop if any of them gains other rows.
admin <<'SQL'
create table storage.buckets (id text primary key, name text not null);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text);
create table storage.migrations (id integer primary key, name varchar(100) unique not null, hash varchar(40), executed_at timestamp default now());
insert into storage.migrations (id, name) values (0, 'create-migrations-table'), (1, 'initialmigration');
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
create table realtime.schema_migrations (version bigint primary key, inserted_at timestamp(0));
insert into realtime.schema_migrations values (20211116024918, now());
SQL

# Fictional accounts and data. Account deletion paths are not exercised here.
pg >/dev/null <<'SQL'
begin;
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('f1c70000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'fictional.a@example.com', 'fictional-not-a-real-hash', now(), '{"provider":"email"}', '{}', now() - interval '20 days', now()),
       ('f1c70000-0000-4000-8000-0000000000b2', 'authenticated', 'authenticated', 'fictional.b@example.com', 'fictional-not-a-real-hash', now(), '{"provider":"email"}', '{}', now() - interval '20 days', now());
insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select u.id::text, u.id, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', now(), now(), now() from auth.users u;
-- A live session with its refresh token, and a pending one-time token, so the
-- recovery runbook's purge step can be tested.
insert into auth.sessions (id, user_id, created_at, updated_at, aal)
values ('f1c70000-0000-4000-8000-0000000000e1', 'f1c70000-0000-4000-8000-0000000000a1', now(), now(), 'aal1');
insert into auth.refresh_tokens (token, user_id, revoked, created_at, updated_at, session_id)
values ('fictional-refresh-token', 'f1c70000-0000-4000-8000-0000000000a1', false, now(), now(), 'f1c70000-0000-4000-8000-0000000000e1');
insert into auth.one_time_tokens (id, user_id, token_type, token_hash, relates_to, created_at, updated_at)
values (gen_random_uuid(), 'f1c70000-0000-4000-8000-0000000000b2', 'recovery_token', 'fictional-token-hash', 'fictional.b@example.com', now(), now());
insert into public.subjects (id, owner_id, name) values
  ('f1c70000-0000-4000-8000-0000000000c1', 'f1c70000-0000-4000-8000-0000000000a1', 'Fictional Algebra'),
  ('f1c70000-0000-4000-8000-0000000000c2', 'f1c70000-0000-4000-8000-0000000000b2', 'Fictional Physics');
insert into public.tasks (owner_id, subject_id, title, due_at) values
  ('f1c70000-0000-4000-8000-0000000000a1', 'f1c70000-0000-4000-8000-0000000000c1', 'Fictional quiz', now() + interval '2 days'),
  ('f1c70000-0000-4000-8000-0000000000a1', null, 'Fictional reading', null),
  ('f1c70000-0000-4000-8000-0000000000b2', 'f1c70000-0000-4000-8000-0000000000c2', 'Fictional lab', now() + interval '1 day');
insert into public.planner_events (owner_id, title, starts_at, ends_at) values
  ('f1c70000-0000-4000-8000-0000000000a1', 'Fictional study block', now() + interval '1 day', now() + interval '1 day 1 hour');
-- A weekly series of 14 with one event moved and one removed.
select set_config('request.jwt.claim.sub', 'f1c70000-0000-4000-8000-0000000000a1', true);
set local role authenticated;
select public.create_planner_series('f1c70000-0000-4000-8000-0000000000f1', (select jsonb_agg(jsonb_build_object('kind', 'class', 'title', 'Fictional weekly class', 'description', null,
  'subject_id', 'f1c70000-0000-4000-8000-0000000000c1', 'starts_at', to_char(timestamp '2027-01-04 01:00' + n * interval '7 days', 'YYYY-MM-DD"T"HH24:MI"Z"'),
  'ends_at', to_char(timestamp '2027-01-04 03:00' + n * interval '7 days', 'YYYY-MM-DD"T"HH24:MI"Z"')) order by n) from generate_series(0, 13) n));
update public.planner_events set starts_at = starts_at + interval '1 day', ends_at = ends_at + interval '1 day' where series_index = 5;
delete from public.planner_events where series_index = 8;
reset role;
select set_config('request.jwt.claim.sub', '', true);
insert into public.weekly_reports (owner_id, period_start, period_end, reporting_timezone, local_start_date, local_end_date, metrics, metrics_version, finalized_at)
values ('f1c70000-0000-4000-8000-0000000000a1', '2026-12-06 16:00+00', '2026-12-13 16:00+00', 'Asia/Kuala_Lumpur', '2026-12-07', '2026-12-13', '{"completed_activity": 0}', 1, '2026-12-14 01:00+00');
insert into unitools_private.email_unsubscribe_tokens (token_hash, owner_id, delivery_id, created_at, expires_at)
values (decode(repeat('ab', 32), 'hex'), 'f1c70000-0000-4000-8000-0000000000b2', 'f1c70000-0000-4000-8000-0000000000d1', now(), now() + interval '365 days');
commit;
SQL
trap - EXIT
echo "$container $network"
