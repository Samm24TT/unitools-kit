// Disposable, fictional databases for the planner series suites.
//
// Every container and network carries a label unique to this run. Cleanup removes
// only those and checks that none is left. Databases have no network at all,
// except where a suite needs the API or the Supabase CLI: those publish one port
// on 127.0.0.1 only. No hosted project is ever contacted.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import { URL } from "node:url";

const images = {
  database: "public.ecr.aws/supabase/postgres:17.12.0.006",
  auth: "public.ecr.aws/supabase/gotrue:v2.199.0",
  rest: "ghcr.io/supabase/postgrest:v16.7",
};
const run = randomBytes(8).toString("hex");
const label = `unitools.series-test=${run}`;
const migrations = new URL("../../migrations/", import.meta.url);
export const seriesMigration = "20261227100000_planner_series.sql";

export const read = (url) => readFileSync(url, "utf8").replace(/\r\n/g, "\n");
export const seriesSql = read(new URL(seriesMigration, migrations));
export const rollbackSql = read(new URL("rollback.sql", import.meta.url));

/** Runs a program; resolves to its exit code and output. */
export function execute(command, args, { input, ...options } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "pipe", ...options });
    let out = "";
    let err = "";
    child.stdout.on("data", (data) => (out += data));
    child.stderr.on("data", (data) => (err += data));
    child.once("error", reject);
    child.once("close", (code) => resolve({ code, out: out.trim(), err: err.trim() }));
    child.stdin.on("error", () => {});
    child.stdin.end(input ?? "");
  });
}
export async function docker(args, input) {
  const result = await execute("docker", args, { input });
  assert.equal(result.code, 0, `docker ${args[0]}: ${result.err}`);
  return result.out;
}
export const psql = (container, sql, { user = "postgres", database = "postgres" } = {}) =>
  docker(
    [
      "exec",
      "-i",
      container,
      "psql",
      "-U",
      user,
      "-d",
      database,
      "-X",
      "-w",
      "-qAt",
    ].concat(["-1", "-v", "ON_ERROR_STOP=1"]),
    sql,
  );

let networks;
/** An internal network, and one that can publish ports on this computer. */
function sharedNetworks() {
  networks ??= (async () => {
    const names = [`series-internal-${run}`, `series-loopback-${run}`];
    await docker(["network", "create", "--internal", "--label", label, names[0]]);
    await docker(["network", "create", "--label", label, names[1]]);
    return names;
  })();
  return networks;
}

/**
 * Starts a database and applies the repository's migrations in order.
 * `series` false stops before the series migration, as production is today.
 * `auth` applies the official Auth service's own migrations first.
 * `publish` opens the database on 127.0.0.1 for the Supabase CLI.
 */
export async function startDatabase(
  name,
  { series = true, auth = false, publish = false } = {},
) {
  const container = `series-${name}-${run}`;
  const password = randomBytes(16).toString("hex");
  const network = auth || publish ? (await sharedNetworks())[publish ? 1 : 0] : "none";
  await docker(
    ["run", "-d", "--name", container, "--label", label, "--network", network].concat(
      publish ? ["-p", "127.0.0.1::5432"] : [],
      ["-e", `POSTGRES_PASSWORD=${password}`, images.database],
    ),
  );
  // Only the final server listens on TCP, not the one that initializes the image.
  const ready = ["exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"];
  for (let i = 0; (await execute("docker", ready)).code !== 0; i++) {
    assert.ok(i < 240, "The database did not start");
    await setTimeout(500);
  }
  // Hosted projects grant less by default than this image does.
  await psql(
    container,
    `alter default privileges for role postgres in schema public
       revoke all on tables from anon, authenticated, service_role;
     alter default privileges for role postgres in schema public
       grant truncate, references, trigger, maintain on tables to service_role;
     alter default privileges for role postgres in schema public
       revoke all on functions from anon, authenticated, service_role;
     alter role supabase_auth_admin password '${password}';
     alter role authenticator password '${password}';`,
    { user: "supabase_admin" },
  );
  if (auth)
    await docker(
      ["run", "--rm", "--label", label, "--network", network].concat(
        Object.entries({
          GOTRUE_DB_DRIVER: "postgres",
          GOTRUE_DB_DATABASE_URL: `postgres://supabase_auth_admin:${password}@${container}:5432/postgres`,
          API_EXTERNAL_URL: "http://localhost",
          GOTRUE_SITE_URL: "http://localhost",
          GOTRUE_JWT_SECRET: randomBytes(32).toString("hex"),
        }).flatMap(([key, value]) => ["-e", `${key}=${value}`]),
        [images.auth, "gotrue", "migrate"],
      ),
    );
  else
    await psql(
      container,
      "alter table auth.users add column if not exists email_confirmed_at timestamptz;",
      { user: "supabase_admin" },
    );
  for (const file of readdirSync(migrations).sort())
    if (series || file < seriesMigration)
      await psql(container, read(new URL(file, migrations)));
  return { container, password };
}

/** Starts the real API server in front of a database. */
export async function startApi({ container, password }) {
  const [internal, loopback] = await sharedNetworks();
  const name = container.replace("series-", "series-rest-");
  const secret = randomBytes(32).toString("hex");
  await docker(
    ["create", "--name", name, "--label", label, "--network", loopback].concat(
      ["-p", "127.0.0.1::3000"],
      Object.entries({
        PGRST_DB_URI: `postgres://authenticator:${password}@${container}:5432/postgres`,
        PGRST_DB_SCHEMAS: "public",
        PGRST_DB_ANON_ROLE: "anon",
        PGRST_JWT_SECRET: secret,
      }).flatMap(([key, value]) => ["-e", `${key}=${value}`]),
      [images.rest],
    ),
  );
  await docker(["network", "connect", internal, name]);
  await docker(["start", name]);
  const origin = `http://127.0.0.1:${await publishedPort(name, 3000)}`;
  for (let i = 0; ; i++) {
    const response = await globalThis.fetch(origin).catch(() => null);
    if (response && response.status < 500) return { origin, secret };
    assert.ok(i < 60, "The API did not start");
    await setTimeout(500);
  }
}
export async function publishedPort(container, port) {
  const [address] = (await docker(["port", container, String(port)])).split("\n");
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  return address.split(":")[1];
}

/** Removes everything this run created, and nothing else. */
export async function cleanUp() {
  const owned = async () => [
    await docker(["ps", "-aq", "--filter", `label=${label}`]),
    await docker(["network", "ls", "-q", "--filter", `label=${label}`]),
  ];
  const [containers, networkIds] = await owned();
  if (containers) await docker(["rm", "-f", "-v", ...containers.split(/\s+/)]);
  if (networkIds) await docker(["network", "rm", ...networkIds.split(/\s+/)]);
  assert.deepEqual(await owned(), ["", ""], "Cleanup left something behind");
}
