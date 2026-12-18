// Runtime check of the send-report-emails Edge Function in the Supabase Edge
// runtime image pinned by the project's Supabase CLI, against a disposable
// database through PostgREST, invoked by the proposed pg_net dispatcher.
//
//   UNITOOLS_TEST_DB_CONTAINER=<container> node supabase/tests/run-sender-runtime.mjs
//
// The container must have all migrations applied, the Auth confirmation
// column (run run-foundation.mjs first) and no published ports. Everything
// runs on a new Docker network created with --internal, which has no route
// to the internet: the live-mode Resend adapter cannot reach Resend, so its
// attempt fails as a network error, and the dry-run instance has no database
// or provider settings at all. All keys are random or fictional and exist
// only for this run. Every container, the network and all fixtures are
// removed at the end.
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import console from "node:console";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, URL } from "node:url";

const images = {
  edge: "public.ecr.aws/supabase/edge-runtime:v1.81.0",
  rest: "ghcr.io/supabase/postgrest:v16.7",
};
const container = process.env.UNITOOLS_TEST_DB_CONTAINER;
assert.ok(container, "Set UNITOOLS_TEST_DB_CONTAINER to a disposable container");
assert.match(container, /^[a-z0-9][a-z0-9_.-]{0,62}$/);

function docker(args, options = {}) {
  const result = spawnSync("docker", args, { encoding: "utf8", ...options });
  if (result.error) throw result.error;
  if (!options.allowFailure) assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
assert.equal(
  docker(["port", container]),
  "",
  "Refusing a container that publishes ports",
);

function sql(text, user = "postgres") {
  return docker(
    [
      "exec",
      "-i",
      container,
      "psql",
      "-U",
      user,
      "-d",
      "postgres",
      "-X",
      "-qAt",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input: text },
  );
}

const tag = randomBytes(4).toString("hex");
const network = `unitools-sender-net-${tag}`;
const names = {
  rest: `unitools-sender-rest-${tag}`,
  gateway: `unitools-sender-gateway-${tag}`,
  dry: `unitools-sender-dry-${tag}`,
  live: `unitools-sender-live-${tag}`,
};
const root = fileURLToPath(new URL("../../", import.meta.url));
const mount = (source, target) => [
  "--mount",
  `type=bind,source=${join(root, source)},target=${target},readonly`,
];

// Random, run-scoped credentials. Never real ones.
const authenticatorPassword = randomBytes(24).toString("base64url");
const jwtSecret = randomBytes(48).toString("base64url");
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const unsigned = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ role: "service_role", iat: now, exp: now + 3600 })}`;
const serviceKey = `${unsigned}.${createHmac("sha256", jwtSecret).update(unsigned).digest("base64url")}`;
const unsubscribeSecret = randomBytes(32).toString("base64url");
const resendKey = "re_fictional_runtime_check";

const owners = [randomUUID(), randomUUID()];
const address = (n) => `runtime-${n}-${owners[n].slice(0, 8)}@example.test`;
const list = owners.map((id) => `'${id}'`).join(", ");

/** One HTTP call from the database through pg_net; returns status and body. */
async function call(url, { method = "POST", body = null } = {}) {
  const id =
    method === "GET"
      ? sql(`select net.http_get(url := '${url}', timeout_milliseconds := 60000);`)
      : sql(
          `select net.http_post(url := '${url}', body := '${JSON.stringify(body).replace(/'/g, "''")}'::jsonb,
            timeout_milliseconds := 60000);`,
        );
  return response(id);
}

async function response(id) {
  assert.match(String(id), /^\d+$/);
  for (let attempt = 0; attempt < 180; attempt += 1) {
    const row = sql(
      `select json_build_object('status', status_code, 'body', content, 'error', error_msg)
        from net._http_response where id = ${id};`,
    );
    if (row) {
      const result = JSON.parse(row);
      assert.equal(result.error, null, `pg_net error: ${result.error}`);
      return {
        status: result.status,
        body: result.body ? JSON.parse(result.body) : null,
      };
    }
    await sleep(500);
  }
  throw new Error("No response from the function");
}

const deliveries = () =>
  sql(
    `select coalesce(md5(string_agg(d::text, '|' order by d.id)), '') from public.email_deliveries d;`,
  );
const issue = () => sql("select unitools_private.issue_report_email_run();");

let failed = true;
try {
  docker(["network", "create", "--internal", network]);
  assert.equal(
    docker(["network", "inspect", network, "--format", "{{.Internal}}"]),
    "true",
  );
  docker(["network", "connect", "--alias", "db", network, container]);

  // PostgREST's login role is reserved; only the image's local superuser may
  // give it a password, inside this container that publishes no ports.
  sql(
    `alter role authenticator with password '${authenticatorPassword}';`,
    "supabase_admin",
  );
  sql(readFileSync(join(root, "supabase/proposals/report_email_dispatch.sql"), "utf8"));
  docker([
    "run",
    "-d",
    "--name",
    names.rest,
    "--network",
    network,
    "--network-alias",
    "rest",
    "-e",
    `PGRST_DB_URI=postgres://authenticator:${authenticatorPassword}@db:5432/postgres`,
    "-e",
    "PGRST_DB_SCHEMAS=public",
    "-e",
    "PGRST_DB_ANON_ROLE=anon",
    "-e",
    "PGRST_DB_EXTRA_SEARCH_PATH=public,extensions",
    "-e",
    `PGRST_JWT_SECRET=${jwtSecret}`,
    images.rest,
  ]);
  const edge = (name, env) =>
    docker([
      "run",
      "-d",
      "--name",
      name,
      "--network",
      network,
      "--network-alias",
      name,
      ...mount("src", "/repo/src"),
      ...mount("supabase/functions", "/repo/supabase/functions"),
      ...mount("supabase/tests/edge-runtime/main", "/repo/main"),
      ...Object.entries(env).flatMap(([key, value]) => ["-e", `${key}=${value}`]),
      images.edge,
      "start",
      "--main-service",
      "/repo/main",
      "--port",
      "9000",
    ]);
  docker([
    "run",
    "-d",
    "--name",
    names.gateway,
    "--network",
    network,
    "--network-alias",
    "gateway",
    ...mount("supabase/tests/edge-runtime/gateway", "/repo/gateway"),
    images.edge,
    "start",
    "--main-service",
    "/repo/gateway",
    "--port",
    "9000",
  ]);
  // Dry run: no settings at all, the default.
  edge(names.dry, {});
  edge(names.live, {
    EMAIL_SENDER_MODE: "live",
    EMAIL_PROVIDER: "resend",
    RESEND_API_KEY: resendKey,
    EMAIL_FROM: "UniTools Kit <reports@example.test>",
    APP_URL: "https://app.example.test",
    EMAIL_UNSUBSCRIBE_SECRET: unsubscribeSecret,
    EMAIL_BATCH_SIZE: "10",
    SUPABASE_URL: "http://gateway:9000",
    SUPABASE_SERVICE_ROLE_KEY: serviceKey,
  });
  for (const name of [names.dry, names.live, names.gateway])
    assert.equal(
      docker([
        "inspect",
        name,
        "--format",
        "{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}",
      ]),
      network,
      "the function containers are attached only to the internal network",
    );

  // Wait until both runtimes answer.
  for (const name of [names.dry, names.live]) {
    let ready = false;
    for (let attempt = 0; attempt < 30 && !ready; attempt += 1) {
      const id = sql(
        `select net.http_get(url := 'http://${name}:9000/', timeout_milliseconds := 5000);`,
      );
      const result = sql(
        `select pg_sleep(1); select coalesce(status_code::text, '') from net._http_response where id = ${id};`,
      );
      ready = result.endsWith("405");
    }
    assert.ok(
      ready,
      `${name} did not start: ${docker(["logs", name], { allowFailure: true })}`,
    );
  }
  console.log("The function loaded in the Edge runtime with all transitive imports.");

  // Fictional owners, each with a finalized report whose email is due now.
  sql(`begin;
    insert into auth.users (id, email, email_confirmed_at) values
      ('${owners[0]}', '${address(0)}', now()), ('${owners[1]}', '${address(1)}', now());
    update public.profiles set created_at = '2026-10-01 00:00+00', weekly_email_enabled = true
      where user_id in (${list});
    insert into public.email_deliveries (owner_id, report_id, payload, recipient_hash, scheduled_for, deadline, next_attempt_at)
      select r.owner_id, r.id, unitools_private.email_payload(r), unitools_private.recipient_hash(u.email),
        t.at, t.at + interval '24 hours', t.at
      from unnest(array[${list}]::uuid[]) owner
      cross join lateral unitools_private.finalize_report_for(owner, '2026-11-04 12:00+08') r
      join auth.users u on u.id = r.owner_id
      cross join (select date_trunc('second', clock_timestamp()) - interval '1 minute' as at) t;
    commit;`);

  // Dry run: valid token shape, no database or provider contact, nothing consumed.
  const before = deliveries();
  const dryToken = issue();
  const dry = await call(`http://${names.dry}:9000/`, { body: { run_token: dryToken } });
  assert.deepEqual(dry, {
    status: 200,
    body: {
      mode: "dry-run",
      rendered: 2,
      providerContacted: false,
      databaseContacted: false,
    },
  });
  assert.equal(deliveries(), before, "a dry run changes no delivery");
  assert.equal(
    sql(`select consumed_at is null from unitools_private.email_delivery_runs
      where token_hash = unitools_private.email_hash('${dryToken}');`),
    "t",
    "a dry run consumes no run token",
  );
  assert.equal(
    (await call(`http://${names.dry}:9000/`, { body: { run_token: "x" } })).status,
    401,
  );
  assert.equal((await call(`http://${names.dry}:9000/`, { method: "GET" })).status, 405);
  console.log(
    "Dry run rendered fictional emails without touching deliveries, tokens or the provider.",
  );

  // Requests that name anything but a token are refused before any work.
  for (const body of [
    { run_token: issue(), recipient: "victim@example.test" },
    { run_token: issue(), report_id: randomUUID() },
  ])
    assert.equal((await call(`http://${names.live}:9000/`, { body })).status, 400);
  assert.equal(
    (await call(`http://${names.live}:9000/`, { body: { run_token: "ab".repeat(32) } }))
      .status,
    401,
  );
  assert.equal(deliveries(), before);

  // Live through the proposed dispatcher: one pass, one token, one sender run.
  sql(`insert into unitools_private.email_dispatch_settings (sender_url)
    values ('http://${names.live}:9000/functions/v1/send-report-emails');`);
  // Tokens issued during this run; the dispatcher's purge removes older ones.
  const consumed = () =>
    Number(
      sql(`select count(*) from unitools_private.email_delivery_runs
        where consumed_at is not null and issued_at > clock_timestamp() - interval '10 minutes';`),
    );
  const consumedBefore = consumed();
  const pass = JSON.parse(sql("select unitools_private.dispatch_report_emails();"));
  assert.equal(pass.due, true);
  const live = await response(pass.request_id);
  assert.equal(live.status, 200);
  // Resend is unreachable from the internal network: the first attempt is
  // uncertain and the run stops, deferring the second email as not sent.
  assert.deepEqual(live.body, {
    mode: "live",
    claimed: 2,
    accepted: 0,
    rejected: 0,
    retrying: 0,
    uncertain: 1,
    notSent: 0,
    deferred: 1,
    leaseLost: 0,
    halted: true,
  });
  assert.equal(
    sql(`select string_agg(status || ',' || attempts || ',' || uncertain || ',' || (request_sha256 is not null)
      || ',' || (next_attempt_at > clock_timestamp()), ' ' order by uncertain desc) from public.email_deliveries;`),
    "retry_wait,1,true,true,true retry_wait,1,false,false,true",
  );
  assert.equal(
    sql(
      `select count(*) from unitools_private.email_unsubscribe_tokens where owner_id in (${list});`,
    ),
    "1",
  );
  assert.equal(consumed(), consumedBefore + 1, "the dispatched token was consumed once");
  console.log(
    "The dispatcher's run token drove claim, pre-send check and completion through PostgREST.",
  );

  // A token is good for one run only.
  const replay = issue();
  const first = await call(`http://${names.live}:9000/`, { body: { run_token: replay } });
  assert.equal(first.status, 200);
  assert.equal(first.body.claimed, 0, "nothing is due during backoff");
  assert.equal(
    (await call(`http://${names.live}:9000/`, { body: { run_token: replay } })).status,
    401,
  );
  console.log("A replayed run token was refused.");

  // Operational logs carry no personal data or credentials.
  const logs = [names.dry, names.live].map((name) =>
    spawnSync("docker", ["logs", name], { encoding: "utf8" }),
  );
  const text = logs.map((result) => result.stdout + result.stderr).join("\n");
  assert.match(text, /report_email_run/);
  assert.match(text, /report_email_dry_run/);
  for (const value of [
    address(0),
    address(1),
    "@example.test",
    dryToken,
    replay,
    serviceKey,
    jwtSecret,
    unsubscribeSecret,
    resendKey,
    ...owners,
  ])
    assert.ok(
      !text.includes(value),
      "a log line contained personal data or a credential",
    );
  console.log("Function logs contained counts and labels only.");
  failed = false;
} finally {
  if (failed)
    for (const name of [names.live, names.dry, names.gateway, names.rest])
      for (const stream of Object.values(
        spawnSync("docker", ["logs", "--tail", "40", name], { encoding: "utf8" }),
      ).filter((value) => typeof value === "string"))
        console.error(stream);
  docker(["rm", "-f", "-v", names.live, names.dry, names.gateway, names.rest], {
    allowFailure: true,
  });
  docker(["network", "disconnect", network, container], { allowFailure: true });
  docker(["network", "rm", network], { allowFailure: true });
  sql(`delete from auth.users where id in (${list});
    drop function if exists unitools_private.dispatch_report_emails(timestamptz);
    drop table if exists unitools_private.email_dispatch_settings;
    drop extension if exists pg_cron;
    drop extension if exists pg_net;`);
  sql("alter role authenticator with password null;", "supabase_admin");
}
console.log("Edge runtime checks passed; containers, network and fixtures removed.");
