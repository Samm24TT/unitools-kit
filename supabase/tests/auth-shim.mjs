// Decides whether the database test runner may add auth.users.email_confirmed_at.
//
// Hosted Supabase Auth, and current local Supabase stacks, already have the
// column. Only the bare base image used for disposable test containers lacks
// it. The runner therefore never alters a database that has the column, never
// alters one it reaches over TCP, and alters a container only when that
// container publishes no ports, as the disposable test containers do.

/**
 * @param {{ hasColumn: boolean, container: string | undefined, publishedPorts: string }} target
 * @returns {"skip" | "add" | "refuse"}
 */
export function authShimAction({ hasColumn, container, publishedPorts }) {
  if (hasColumn) return "skip";
  if (!container) return "refuse";
  if (publishedPorts.trim() !== "") return "refuse";
  return "add";
}

export const authShimSql =
  "alter table auth.users add column if not exists email_confirmed_at timestamptz;";

export const authColumnSql = `select exists (
  select 1 from information_schema.columns
  where table_schema = 'auth' and table_name = 'users' and column_name = 'email_confirmed_at'
);`;
