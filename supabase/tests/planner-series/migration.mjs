// The migration is all or nothing, reversible, and works through the Supabase CLI.
import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { Session, tx } from "./database.mjs";
import {
  execute,
  publishedPort,
  rollbackSql,
  seriesMigration,
  seriesSql,
} from "./docker.mjs";

const repository = fileURLToPath(new URL("../../../", import.meta.url));

/** Everything the migration touches, plus every stored event, as one text. */
export const plannerState = `select string_agg(x, E'\\n' order by x) from (
  select attname || ' ' || format_type(atttypid, atttypmod) || ' ' || attnotnull || coalesce(attacl::text, '') x
    from pg_attribute where attrelid = 'public.planner_events'::regclass and attnum > 0 and not attisdropped
  union all select conname || ' ' || pg_get_constraintdef(oid) from pg_constraint
    where conrelid = 'public.planner_events'::regclass
  union all select pg_get_indexdef(indexrelid) from pg_index where indrelid = 'public.planner_events'::regclass
  union all select pg_get_functiondef(oid) || coalesce(proacl::text, '') from pg_proc
    where pronamespace in ('public'::regnamespace, 'unitools_private'::regnamespace) and prokind = 'f'
  union all select e::text from public.planner_events e) q`;

const events = (owner) =>
  `insert into public.planner_events(owner_id, title, starts_at, ends_at)
   select '${owner}', 'Kept ' || n, now(), now() + interval '1 hour' from generate_series(1, 3) n`;
/** The line after each statement's end, outside function bodies. */
function statementEnds(sql) {
  let quoted = false;
  const ends = [];
  sql.split("\n").forEach((line, index) => {
    if ((line.match(/\$\$/g) ?? []).length % 2) quoted = !quoted;
    if (!quoted && /;\s*$/.test(line)) ends.push(index + 1);
  });
  return ends;
}

export async function migration(db, results) {
  const check = (name, test) => results.check(name, test);
  const owner = await db.account();
  await db.ok(events(owner));
  const state = () => db.ok(plannerState);
  const before = await state();
  const apply = (sql) => db.ok(`begin; ${sql}\n; commit`);

  await check("a failure after any statement leaves nothing behind", async () => {
    const lines = seriesSql.split("\n");
    const ends = statementEnds(seriesSql);
    assert.equal(ends.length, 9);
    for (const end of ends) {
      const part = lines.slice(0, end).join("\n");
      await db.fails(`begin; ${part}\nselect 1/0; commit`, "22012");
      assert.equal(await state(), before, `after line ${end}`);
    }
  });
  await check("a lock timeout leaves nothing behind", async () => {
    const student = new Session(db.container, "student");
    try {
      await student.begin(owner);
      await student.run("update public.planner_events set title = 'Held'");
      const limited = `begin; set local lock_timeout = '300ms'; ${seriesSql}\n; commit`;
      await db.fails(limited, "55P03");
      await student.run("rollback");
    } finally {
      await student.end();
    }
    assert.equal(await state(), before);
  });
  const { rows } = JSON.parse(
    await db.ok(
      "select json_build_object('rows', json_agg(e order by id)) from public.planner_events e",
    ),
  );
  let applied;
  await check(
    "existing events keep every value and get empty series fields",
    async () => {
      await apply(seriesSql);
      applied = await state();
      const empty = {
        series_id: null,
        series_index: null,
        series_starts_at: null,
        series_ends_at: null,
        is_time_exception: false,
      };
      assert.deepEqual(
        (await db.rows(owner)).sort((x, y) => (x.id < y.id ? -1 : 1)),
        rows.map((row) => ({ ...row, ...empty })),
      );
    },
  );
  await check("it cannot be applied twice", async () => {
    await db.fails(`begin; ${seriesSql}\n; commit`, "42701");
    assert.equal(await state(), applied);
  });
  await check(
    "the rollback restores the schema, privileges, functions and events",
    async () => {
      await apply(rollbackSql);
      assert.equal(await state(), before);
    },
  );
  await check("a rollback keeps the events of a series as ordinary events", async () => {
    await apply(seriesSql);
    assert.equal(await state(), applied);
    const id = await db.series(owner, 5);
    const plain = (row) => [row.id, row.title, row.starts_at, row.ends_at, row.revision];
    const saved = (await db.rows(owner, id)).map(plain);
    await apply(rollbackSql);
    const kept = JSON.parse(
      await db.ok(
        "select json_agg(e order by starts_at, id) from public.planner_events e",
      ),
    ).map(plain);
    for (const row of saved)
      assert.deepEqual(
        kept.find(([key]) => key === row[0]),
        row,
      );
    const edit = "update public.planner_events set title = 'Still editable' returning id";
    assert.equal((await db.ok(tx(owner, edit))).split("\n").length, 8);
  });
  await db.drop(owner);
}

/** `supabase db push`, as for a hosted project, against this loopback database. */
export async function cliMigration(db, results) {
  const check = (name, test) => results.check(name, test);
  const folder = mkdtempSync(join(tmpdir(), "unitools-series-"));
  const source = join(repository, "supabase", "migrations");
  const work = join(folder, "supabase", "migrations");
  mkdirSync(work, { recursive: true });
  const names = readdirSync(source).sort();
  for (const name of names) copyFileSync(join(source, name), join(work, name));
  const history = names
    .filter((name) => name < seriesMigration)
    .map((name) => `('${name.split("_")[0]}', '${name.slice(15, -4)}')`);
  await db.ok(`create schema if not exists supabase_migrations;
    create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
    insert into supabase_migrations.schema_migrations(version, name) values ${history}`);
  const owner = await db.account();
  await db.ok(events(owner));
  const state = async () =>
    `${await db.ok(plannerState)}\n${await db.ok("select string_agg(version, ',' order by version) from supabase_migrations.schema_migrations")}`;

  const url = `postgresql://postgres:${db.password}@127.0.0.1:${await publishedPort(db.container, 5432)}/postgres?sslmode=disable`;
  // No stored login, project link or proxy may turn this into a hosted call.
  const env = { ...process.env, SUPABASE_TELEMETRY_DISABLED: "1", DO_NOT_TRACK: "1" };
  for (const key of Object.keys(env))
    if (/^(SUPABASE_(ACCESS_TOKEN|PROJECT_ID|DB_PASSWORD)|PG[A-Z]+)$/.test(key))
      delete env[key];
  const cli = join(repository, "node_modules", "supabase", "dist", "supabase.js");
  const push = () =>
    execute(
      process.execPath,
      [cli, "db", "push", "--db-url", url, "--workdir", folder, "--yes"],
      { env },
    );
  const before = await state();
  try {
    await check(
      "a failing migration through the CLI leaves nothing, history included",
      async () => {
        writeFileSync(join(work, seriesMigration), `${seriesSql}\nselect 1/0;\n`);
        const { code, out, err } = await push();
        assert.notEqual(code, 0);
        assert.match(out + err, /22012/);
        assert.equal(await state(), before);
      },
    );
    await check("the migration applies through the CLI and is recorded", async () => {
      writeFileSync(join(work, seriesMigration), seriesSql);
      const { code, out, err } = await push();
      assert.equal(code, 0, (out + err).replaceAll(db.password, "(hidden)").slice(-500));
      assert.match(await state(), /20261227100000$/);
      assert.equal((await db.rows(owner, await db.series(owner, 26))).length, 26);
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
