-- Read-only catalog and data fingerprint for the AnyWeek backup checks.
-- Returns one JSON value: object names, row counts and md5 fingerprints only.
-- Grants are read from the access lists in the system catalogs, never from
-- information_schema, whose grant views show only what involves the querying
-- role: on production the read-only query role is not a member of anon,
-- authenticated or service_role and would see none of their grants.
with app_tables as (
  select n.nspname s, c.relname t, c.relrowsecurity rls
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and n.nspname in ('public', 'unitools_private')
), data_tables as (
  select s, t from app_tables
  union all
  select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r' and ((n.nspname = 'auth' and c.relname in ('users', 'identities'))
    or (n.nspname = 'supabase_migrations' and c.relname = 'schema_migrations'))
), measured as (
  select s, t,
    (xpath('/row/c/text()', query_to_xml(format('select count(*) c from %I.%I', s, t), false, true, '')))[1]::text::bigint n,
    (xpath('/row/c/text()', query_to_xml(format('select md5(coalesce(string_agg(x::text, %L order by x::text), %L)) c from %I.%I x', '|', '', s, t), false, true, '')))[1]::text fp
  from data_tables
)
select json_build_object(
  'tables', (select coalesce(json_agg(json_build_object('s', s, 't', t, 'rls', rls) order by s, t), '[]') from app_tables),
  'data', (select coalesce(json_agg(json_build_object('s', s, 't', t, 'n', n, 'fp', fp) order by s, t), '[]') from measured),
  'migrations', (select coalesce(json_agg(version order by version), '[]') from supabase_migrations.schema_migrations),
  'policies', (select coalesce(json_agg(json_build_object('s', schemaname, 't', tablename, 'p', policyname) order by 1), '[]')
    from pg_policies where schemaname in ('public', 'unitools_private')),
  'triggers', (select coalesce(json_agg(json_build_object('s', n.nspname, 't', c.relname, 'g', t.tgname) order by n.nspname, c.relname, t.tgname), '[]')
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    join pg_proc p on p.oid = t.tgfoid join pg_namespace pn on pn.oid = p.pronamespace
    where not t.tgisinternal and (n.nspname in ('public', 'unitools_private')
      or (n.nspname = 'auth' and pn.nspname not in ('auth', 'pg_catalog', 'extensions')))),
  'functions', (select coalesce(json_agg(json_build_object('s', n.nspname, 'f', p.proname) order by n.nspname, p.proname), '[]')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'unitools_private')),
  -- Full definitions, so a changed limit, column list, predicate or foreign key
  -- action shows, not only a missing name. Unvalidated constraints and invalid
  -- indexes differ too. The simplified format (true) prints a restored check
  -- the same as its original, whose redundant parentheses a restore drops.
  -- It also shortens table names on the reader's search path, so those are
  -- written out (foreign keys) or left to s and t (indexes).
  'constraints', (select coalesce(json_agg(json_build_object('s', n.nspname, 't', c.relname, 'k', k.conname, 'v', k.convalidated, 'd', case when k.contype = 'f'
        then regexp_replace(pg_get_constraintdef(k.oid, true), 'REFERENCES [^(]+', 'REFERENCES ' || (select fn.nspname || '.' || f.relname from pg_class f join pg_namespace fn on fn.oid = f.relnamespace where f.oid = k.confrelid))
        else pg_get_constraintdef(k.oid, true) end)
      order by n.nspname, c.relname, k.conname), '[]')
    from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'unitools_private')),
  'indexes', (select coalesce(json_agg(json_build_object('s', n.nspname, 't', c.relname, 'i', ic.relname, 'v', i.indisvalid and i.indisready, 'd', regexp_replace(pg_get_indexdef(i.indexrelid, 0, true), ' ON .*? USING ', ' USING '))
      order by n.nspname, c.relname, ic.relname), '[]')
    from pg_index i join pg_class c on c.oid = i.indrelid join pg_class ic on ic.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'unitools_private')),
  -- Generated columns: their expression is part of the data model.
  'generated', (select coalesce(json_agg(json_build_object('s', n.nspname, 't', c.relname, 'c', a.attname, 'd', pg_get_expr(x.adbin, x.adrelid, true))
      order by n.nspname, c.relname, a.attname), '[]')
    from pg_attribute a join pg_attrdef x on x.adrelid = a.attrelid and x.adnum = a.attnum join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
    where a.attgenerated <> '' and n.nspname in ('public', 'unitools_private')),
  'table_grants', (select coalesce(json_agg(distinct jsonb_build_object('s', n.nspname, 't', c.relname, 'r', coalesce(g.rolname, 'PUBLIC'), 'p', x.privilege_type, 'o', x.is_grantable)), '[]')
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x left join pg_roles g on g.oid = x.grantee
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname in ('public', 'unitools_private')
      and coalesce(g.rolname, 'PUBLIC') in ('PUBLIC', 'anon', 'authenticated', 'service_role')),
  -- Column-level grants, exactly: one entry per column, role and privilege, read
  -- from the column ACLs themselves (table-level grants never appear there).
  'column_grants', (select coalesce(json_agg(jsonb_build_object('s', n.nspname, 't', c.relname, 'c', a.attname, 'r', coalesce(g.rolname, 'PUBLIC'),
      'p', x.privilege_type, 'o', x.is_grantable) order by n.nspname, c.relname, a.attname, coalesce(g.rolname, 'PUBLIC'), x.privilege_type), '[]')
    from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
    cross join lateral aclexplode(a.attacl) x left join pg_roles g on g.oid = x.grantee
    where a.attacl is not null and a.attnum > 0 and not a.attisdropped and n.nspname in ('public', 'unitools_private')
      and coalesce(g.rolname, 'PUBLIC') in ('PUBLIC', 'anon', 'authenticated', 'service_role')),
  -- One entry per function (by signature), grantee and grant option. 'd' marks a
  -- function whose access list equals PostgreSQL's default, whether left implicit
  -- (null) or written out: a dump then holds no GRANT for it. Comparisons use the
  -- privileges, never 'd', so equivalent implicit and explicit lists compare equal.
  'function_grants', (select coalesce(json_agg(distinct jsonb_build_object('s', n.nspname, 'f', p.proname,
      'a', pg_get_function_identity_arguments(p.oid), 'sig', format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)),
      'r', coalesce(g.rolname, 'PUBLIC'), 'o', x.is_grantable,
      'd', p.proacl is null or (p.proacl @> acldefault('f', p.proowner) and acldefault('f', p.proowner) @> p.proacl))), '[]')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x left join pg_roles g on g.oid = x.grantee
    where n.nspname in ('public', 'unitools_private') and x.privilege_type = 'EXECUTE'
      and coalesce(g.rolname, 'PUBLIC') in ('PUBLIC', 'anon', 'authenticated', 'service_role')),
  -- Effective privileges per API role, including those inherited from PUBLIC.
  'effective_tables', (select coalesce(json_agg(json_build_object('s', a.s, 't', a.t, 'r', r.rolname,
      'p', (select coalesce(string_agg(x, ',' order by x), '') from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) x
            where has_table_privilege(r.rolname, format('%I.%I', a.s, a.t), x)),
      'c', (select coalesce(string_agg(x, ',' order by x), '') from unnest(array['SELECT','INSERT','UPDATE']) x
            where has_any_column_privilege(r.rolname, format('%I.%I', a.s, a.t), x))) order by a.s, a.t, r.rolname), '[]')
    from app_tables a cross join (select rolname from pg_roles where rolname in ('anon', 'authenticated', 'service_role')) r),
  'effective_functions', (select coalesce(json_agg(json_build_object('f', n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
      'x', (select coalesce(string_agg(r.rolname, ',' order by r.rolname), '') from pg_roles r
            where r.rolname in ('anon', 'authenticated', 'service_role') and has_function_privilege(r.rolname, p.oid, 'EXECUTE'))) order by 1), '[]')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'unitools_private')),
  'auth_version', (select max(version) from auth.schema_migrations),
  'auth_state', json_build_object(
    'sessions', (select count(*) from auth.sessions),
    'refresh_tokens', (select count(*) from auth.refresh_tokens),
    'one_time_tokens', (select count(*) from auth.one_time_tokens),
    'orphan_identities', (select count(*) from auth.identities i where not exists (select 1 from auth.users u where u.id = i.user_id))),
  -- Temporary login roles the Supabase CLI creates when it has no password.
  -- Any creation, re-creation (new oid), reactivation (expiry), login change or
  -- new membership shows here, after the fact. Password changes are not visible
  -- in pg_roles; the backup watches for the CLI's own messages instead.
  -- login-roles.sql runs the same query on its own, around every CLI call.
  'cli_login_roles', (select coalesce(json_agg(json_build_object('n', r.rolname, 'oid', r.oid, 'login', r.rolcanlogin,
      'v', r.rolvaliduntil, 'conn', r.rolconnlimit,
      'member_of', (select coalesce(json_agg(b.rolname order by b.rolname), '[]') from pg_auth_members m join pg_roles b on b.oid = m.roleid where m.member = r.oid))
      order by r.rolname), '[]')
    from pg_roles r where r.rolname like 'cli\_login\_%'),
  -- Tables outside AnyWeek's data, which the backup leaves out: Supabase's own
  -- Storage, Realtime, Vault and similar tables, recreated by a new project's
  -- services. The backup stops if any holds rows other than its service's own
  -- migration records.
  -- 'n' is null when the querying role cannot read the table; the backup treats
  -- that as a failure, never as empty.
  'other_tables', (select coalesce(json_agg(json_build_object('s', n.nspname, 't', c.relname,
      'n', case when has_table_privilege(c.oid, 'SELECT')
        then (xpath('/row/c/text()', query_to_xml(format('select count(*) c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::bigint end)
      order by n.nspname, c.relname), '[]')
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and n.nspname not in ('public', 'unitools_private', 'auth', 'supabase_migrations', 'pg_catalog', 'information_schema')
      and n.nspname !~ '^pg_(toast|temp)'),
  'outbound_extensions', (select coalesce(json_agg(extname order by extname), '[]') from pg_extension where extname in ('pg_net', 'http', 'dblink', 'postgres_fdw'))
) as r;
