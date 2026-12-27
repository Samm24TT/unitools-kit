// The backup catalog (ops/backup/catalog.sql) records constraint, index and
// generated-column definitions. They must compare equal after a dump and
// restore, whoever reads them, and differ after any change.
import assert from "node:assert/strict";
import { docker, execute, psql, read } from "./docker.mjs";
import { URL } from "node:url";

const catalogSql = read(new URL("../../../ops/backup/catalog.sql", import.meta.url));
const lists = ["constraints", "indexes", "generated"];

export async function catalog(db, results) {
  const check = (name, test) => results.check(name, test);
  const { container } = db;
  // What the catalog reads and only the Supabase CLI creates.
  await db.ok(`create schema supabase_migrations;
    create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text)`);
  const catalogOf = async (database, user = "postgres", searchPath = "public") => {
    const result = await execute(
      "docker",
      ["exec", "-i", "-e", `PGOPTIONS=-c search_path=${searchPath}`, container].concat([
        "psql",
        "-U",
        user,
        "-d",
        database,
        "-X",
        "-w",
        "-qAt",
        "-v",
        "ON_ERROR_STOP=1",
      ]),
      { input: catalogSql },
    );
    assert.equal(result.code, 0, result.err);
    const all = JSON.parse(result.out);
    return Object.fromEntries(lists.map((name) => [name, all[name]]));
  };
  const source = await catalogOf("postgres");

  await check(
    "the planner's limit, partial index and exception rule are recorded",
    () => {
      const find = (list, key, name) =>
        source[list].find((item) => item[key] === name)?.d;
      assert.equal(
        find("constraints", "k", "planner_events_series_limit"),
        "CHECK (series_index >= 1 AND series_index <= 26)",
      );
      assert.match(
        find("indexes", "i", "planner_events_series_idx"),
        /UNIQUE.*\(owner_id, series_id, series_index\) WHERE series_id IS NOT NULL$/,
      );
      assert.match(
        find("generated", "c", "is_time_exception"),
        /starts_at <> series_starts_at/,
      );
    },
  );
  await check("the definitions do not depend on who reads them", async () => {
    for (const [user, path] of [
      ["postgres", "extensions"],
      ["postgres", "public,auth"],
      ["supabase_admin", "auth"],
    ])
      assert.deepEqual(
        await catalogOf("postgres", user, path),
        source,
        `${user} ${path}`,
      );
  });
  const admin = { user: "supabase_admin" };
  const inside = (command) =>
    docker(["exec", container, "bash", "-c", `set -eo pipefail; ${command}`]);
  await inside("createdb -U supabase_admin restored");
  await inside(
    `pg_dump -U supabase_admin -d postgres -s -n public -n unitools_private -n auth -n supabase_migrations |
     sed -E 's/^CREATE SCHEMA public;/CREATE SCHEMA IF NOT EXISTS public;/' |
     psql -U supabase_admin -d restored -X -q -v ON_ERROR_STOP=1 >/dev/null`,
  );
  await check("a dump and restore keeps every definition equal", async () =>
    assert.deepEqual(await catalogOf("restored"), source),
  );
  const table = "alter table public.planner_events";
  const changes = {
    "an index without its predicate": [
      "indexes",
      `drop index public.planner_events_series_idx;
       create unique index planner_events_series_idx on public.planner_events (owner_id, series_id, series_index)`,
    ],
    "another predicate": [
      "indexes",
      `drop index public.planner_events_series_idx;
       create unique index planner_events_series_idx on public.planner_events (owner_id, series_id, series_index)
         where series_index is not null and series_index > 1`,
    ],
    "an index that is not unique": [
      "indexes",
      `drop index public.planner_events_series_idx;
       create index planner_events_series_idx on public.planner_events (owner_id, series_id, series_index)
         where series_id is not null`,
    ],
    "another limit": [
      "constraints",
      `${table} drop constraint planner_events_series_limit,
         add constraint planner_events_series_limit check (series_index between 1 and 27)`,
    ],
    "a constraint that was not validated": [
      "constraints",
      `${table} drop constraint planner_events_series_limit,
         add constraint planner_events_series_limit check (series_index between 1 and 26) not valid`,
    ],
    "a foreign key with another action": [
      "constraints",
      `${table} drop constraint planner_events_owner_id_fkey,
         add constraint planner_events_owner_id_fkey foreign key (owner_id) references public.profiles(user_id)`,
    ],
    "another exception rule": [
      "generated",
      `${table} drop column is_time_exception;
       ${table} add column is_time_exception boolean not null
         generated always as (series_id is not null and starts_at <> series_starts_at) stored`,
    ],
  };
  for (const [name, [list, sql]] of Object.entries(changes))
    await check(`detects ${name}`, async () => {
      await inside("createdb -U supabase_admin -T restored changed");
      try {
        await psql(container, sql, { ...admin, database: "changed" });
        const found = await catalogOf("changed");
        for (const other of lists)
          (other === list ? assert.notDeepEqual : assert.deepEqual)(
            found[other],
            source[other],
          );
      } finally {
        await inside("dropdb -U supabase_admin changed");
      }
    });
}
