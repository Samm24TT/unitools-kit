-- Read-only snapshot of the temporary login roles the Supabase CLI creates or
-- renews in the database when it has no password (cli_login_*). The backup
-- takes it before and after every CLI call that can reach the database and
-- stops on any difference: a new role, a re-created one (new oid), a renewed
-- expiry, a login change or a new membership. It sees such a change only after
-- it happened; password-only changes are not visible here at all.
select json_build_object('cli_login_roles', (select coalesce(json_agg(json_build_object('n', r.rolname, 'oid', r.oid, 'login', r.rolcanlogin,
    'v', r.rolvaliduntil, 'conn', r.rolconnlimit,
    'member_of', (select coalesce(json_agg(b.rolname order by b.rolname), '[]') from pg_auth_members m join pg_roles b on b.oid = m.roleid where m.member = r.oid))
    order by r.rolname), '[]')
  from pg_roles r where r.rolname like 'cli\_login\_%')) as r;
