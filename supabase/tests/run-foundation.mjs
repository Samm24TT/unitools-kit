import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import console from "node:console";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import process from "node:process";
import { clearTimeout, setTimeout } from "node:timers";
import { URL } from "node:url";
import { authColumnSql, authShimAction, authShimSql } from "./auth-shim.mjs";

const env = { ...process.env };
// Force TCP loopback and ignore any inherited remote connection service.
delete env.PGSERVICE;
delete env.PGSERVICEFILE;
delete env.PGHOSTADDR;
env.PGHOST = "127.0.0.1";
env.PGPORT = process.env.UNITOOLS_TEST_DB_PORT ?? "54322";
env.PGDATABASE = "postgres";
env.PGUSER = "postgres";
assert.match(env.PGPORT, /^\d+$/);
const psqlArgs = [
  "-X",
  "-w",
  "-qAt",
  "-v",
  "ON_ERROR_STOP=1",
  "-v",
  "VERBOSITY=sqlstate",
];
// Optional: run psql inside a disposable local container that publishes no ports,
// for machines without a host psql. The default connects over TCP loopback.
const container = process.env.UNITOOLS_TEST_DB_CONTAINER;
if (container !== undefined) assert.match(container, /^[a-z0-9][a-z0-9_.-]{0,62}$/);
const [command, args] = container
  ? [
      "docker",
      ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", ...psqlArgs],
    ]
  : ["psql", psqlArgs];

function query(sql, expectedError) {
  const result = spawnSync(command, args, {
    env,
    input: sql,
    encoding: "utf8",
    timeout: 12000,
  });
  if (result.error) throw result.error;
  if (expectedError) {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, new RegExp(`\\b${expectedError}\\b`));
  } else {
    assert.equal(result.status, 0, result.stderr);
  }
}

// Starts a session that runs holderSql inside an open transaction and keeps its locks.
async function startHolder(holderSql) {
  const holder = spawn(command, args, { env, stdio: ["pipe", "pipe", "pipe"] });
  const closed = new Promise((resolve) => holder.once("close", resolve));
  try {
    await new Promise((resolve, reject) => {
      let output = "";
      let errors = "";
      const timeout = setTimeout(
        () => reject(new Error("Lock holder did not start")),
        8000,
      );
      const done = (callback, value) => {
        clearTimeout(timeout);
        callback(value);
      };
      holder.once("error", (error) => done(reject, error));
      holder.once("close", () => done(reject, new Error(errors || "Lock holder exited")));
      holder.stderr.on("data", (chunk) => (errors += chunk));
      holder.stdout.on("data", (chunk) => {
        output += chunk;
        if (output.includes("lock-ready")) done(resolve);
      });
      holder.stdin.write(`begin; ${holderSql}; select 'lock-ready';\n`);
    });
  } catch (error) {
    holder.kill();
    await closed;
    throw error;
  }
  return { holder, closed };
}

// The contender must block on the holder's locks and time out.
async function concurrent(holderSql, contenderSql) {
  const { holder, closed } = await startHolder(holderSql);
  try {
    query(`begin; set local lock_timeout = '400ms'; ${contenderSql}; rollback;`, "55P03");
    holder.stdin.end("commit;\n");
    assert.equal(await closed, 0);
  } finally {
    holder.kill();
    await closed;
  }
}

// The contender waits without a timeout until the holder commits, then finishes.
// Returns the contender's output so the caller can check what it changed.
async function raced(holderSql, contenderSql) {
  const { holder, closed } = await startHolder(holderSql);
  const contender = spawn(command, args, { env, stdio: ["pipe", "pipe", "pipe"] });
  const finished = new Promise((resolve) => contender.once("close", resolve));
  let output = "";
  let errors = "";
  contender.stdout.on("data", (chunk) => (output += chunk));
  contender.stderr.on("data", (chunk) => (errors += chunk));
  try {
    contender.stdin.end(`begin; ${contenderSql}; commit;\n`);
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.equal(contender.exitCode, null, "Contender should wait for the holder");
    holder.stdin.end("commit;\n");
    assert.equal(await closed, 0);
    assert.equal(await finished, 0, errors);
    return output.trim();
  } finally {
    holder.kill();
    contender.kill();
    await closed;
    await finished;
  }
}

// Hosted Supabase Auth records email confirmation in auth.users.email_confirmed_at.
// The bare base image used for disposable containers lacks that column. Add it
// only to a disposable container that publishes no ports; never alter a
// database reached over TCP or one that already has the column.
function hasConfirmationColumn() {
  const result = spawnSync(command, args, {
    env,
    input: authColumnSql,
    encoding: "utf8",
    timeout: 12000,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim() === "t";
}
// A port listing that cannot be read is treated as published.
function publishedPorts() {
  if (!container) return "";
  const ports = spawnSync("docker", ["port", container], {
    encoding: "utf8",
    timeout: 12000,
  });
  return ports.error || ports.status !== 0 ? "?" : ports.stdout;
}
const shimAction = authShimAction({
  hasColumn: hasConfirmationColumn(),
  container,
  publishedPorts: publishedPorts(),
});
if (shimAction === "refuse") {
  throw new Error(
    "auth.users lacks email_confirmed_at. Run against a disposable container that publishes no ports (UNITOOLS_TEST_DB_CONTAINER) instead of altering this database.",
  );
}
if (shimAction === "add") {
  // Only the image's local superuser may alter Auth tables.
  const shim = spawnSync(
    "docker",
    [
      "exec",
      "-i",
      container,
      "psql",
      "-U",
      "supabase_admin",
      "-d",
      "postgres",
      ...psqlArgs,
    ],
    { env, input: authShimSql, encoding: "utf8", timeout: 12000 },
  );
  if (shim.error) throw shim.error;
  assert.equal(shim.status, 0, shim.stderr);
  assert.ok(hasConfirmationColumn(), "The Auth test column was not added");
}

query(readFileSync(new URL("foundation.sql", import.meta.url), "utf8"));
console.log("Foundation constraints, privileges, rollback and cascade checks passed.");

const owner = randomUUID();
const subject = randomUUID();
const task = randomUUID();
const asOwner = `set local role authenticated; set local request.jwt.claim.sub = '${owner}';`;
const transition = (revision, status) =>
  `select public.transition_task('${task}', ${revision}, '${status}');`;
query(`begin;
  insert into auth.users(id, email) values ('${owner}', '${owner}@example.com');
  insert into public.subjects(id, owner_id, name) values ('${subject}', '${owner}', 'Concurrency fixture');
  insert into public.tasks(id, owner_id, title) values ('${task}', '${owner}', 'Concurrency fixture');
  commit;`);

try {
  await concurrent(
    asOwner + transition(1, "completed"),
    asOwner + transition(1, "in_progress"),
  );
  query(`begin; ${asOwner} ${transition(1, "in_progress")} rollback;`, "40001");
  query(`do $$ begin
    assert (select count(*) = 2 from public.task_history where task_id = '${task}');
  end $$;`);

  const assign = `update public.tasks set subject_id = '${subject}' where id = '${task}';`;
  await concurrent(
    asOwner + `select public.remove_subject('${subject}');`,
    asOwner + assign,
  );
  query(`begin; ${asOwner} set constraints all immediate; ${assign} rollback;`, "23503");

  await concurrent(
    `update public.profiles set deletion_requested_at = now() where user_id = '${owner}';`,
    asOwner + transition(2, "pending"),
  );
  query(`begin; ${asOwner} ${transition(2, "pending")} rollback;`, "42501");
  console.log(
    "Concurrent transitions, subject assignment and profile deactivation checks passed.",
  );
} finally {
  query(`delete from auth.users where id = '${owner}';`);
}

query(readFileSync(new URL("planner.sql", import.meta.url), "utf8"));
console.log(
  "Planner constraints, isolation, revisions, detachment and cascade checks passed.",
);

const plannerOwner = randomUUID();
const plannerSubject = randomUUID();
const plannerSpare = randomUUID();
const plannerEvent = randomUUID();
const asPlanner = `set local role authenticated; set local request.jwt.claim.sub = '${plannerOwner}';`;
const edit = (revision, title) =>
  `update public.planner_events set title = '${title}' where id = '${plannerEvent}' and revision = ${revision} returning revision`;
const removeEvent = (revision) =>
  `delete from public.planner_events where id = '${plannerEvent}' and revision = ${revision} returning id`;
const plannerState = (revision, title) =>
  query(`do $$ begin
    assert (select revision = ${revision} and title = '${title}'
      from public.planner_events where id = '${plannerEvent}');
  end $$;`);
query(`begin;
  insert into auth.users(id, email) values ('${plannerOwner}', '${plannerOwner}@example.com');
  insert into public.subjects(id, owner_id, name) values
    ('${plannerSubject}', '${plannerOwner}', 'Planner concurrency subject'),
    ('${plannerSpare}', '${plannerOwner}', 'Planner spare subject');
  insert into public.planner_events(id, owner_id, title, starts_at, ends_at) values
    ('${plannerEvent}', '${plannerOwner}', 'Planner fixture', '2026-12-14 01:00+00', '2026-12-14 02:00+00');
  commit;`);

try {
  // A write holding the profile lock blocks a concurrent delete of the same owner.
  await concurrent(asPlanner + edit(1, "Held edit"), asPlanner + removeEvent(1));
  plannerState(2, "Held edit");

  // Without a timeout, a delete or update that expected the old revision waits,
  // then changes nothing once the competing edit commits.
  assert.equal(
    await raced(asPlanner + edit(2, "Winning edit"), asPlanner + removeEvent(2)),
    "",
  );
  plannerState(3, "Winning edit");
  assert.equal(
    await raced(
      asPlanner + edit(3, "First writer"),
      asPlanner + edit(3, "Second writer"),
    ),
    "",
  );
  plannerState(4, "First writer");

  // Subject removal and a concurrent assignment are serialized by the profile lock;
  // after removal the assignment is rejected by the same-owner foreign key.
  const assign = `update public.planner_events set subject_id = '${plannerSubject}' where id = '${plannerEvent}'`;
  await concurrent(
    asPlanner + `select public.remove_subject('${plannerSubject}')`,
    asPlanner + assign,
  );
  query(`begin; ${asPlanner} ${assign}; rollback;`, "23503");
  plannerState(4, "First writer");

  // The foreign key action that clears subject_id fires the planner statement
  // trigger, which takes the owner's profile lock before touching event rows.
  query(`begin; ${asPlanner} update public.planner_events set subject_id = '${plannerSpare}'
    where id = '${plannerEvent}'; commit;`);
  plannerState(5, "First writer");
  await concurrent(
    `select 1 from public.profiles where user_id = '${plannerOwner}' for update`,
    `set local request.jwt.claim.sub = '${plannerOwner}'; delete from public.subjects where id = '${plannerSpare}'`,
  );
  query(`begin; set local request.jwt.claim.sub = '${plannerOwner}';
    delete from public.subjects where id = '${plannerSpare}'; commit;`);
  query(`do $$ begin
    assert (select subject_id is null and revision = 6 from public.planner_events where id = '${plannerEvent}');
  end $$;`);

  // Deactivation waits for, then blocks, planner writes.
  await concurrent(
    `update public.profiles set deletion_requested_at = now() where user_id = '${plannerOwner}'`,
    asPlanner + edit(6, "Blocked edit"),
  );
  query(`begin; ${asPlanner} ${edit(6, "After deactivation")}; rollback;`, "42501");
  query(`begin; ${asPlanner} ${removeEvent(6)}; rollback;`, "42501");
  console.log(
    "Planner lock ordering, stale races, subject removal and deactivation checks passed.",
  );
} finally {
  query(`delete from auth.users where id = '${plannerOwner}';`);
}
query(`do $$ begin
  assert not exists (select 1 from public.planner_events where owner_id = '${plannerOwner}');
  assert not exists (select 1 from public.subjects where owner_id = '${plannerOwner}');
end $$;`);
console.log("Planner account deletion cascade check passed.");

query(readFileSync(new URL("reports.sql", import.meta.url), "utf8"));
console.log(
  "Report metrics, periods, isolation, immutability and cascade checks passed.",
);

function value(sql) {
  const result = spawnSync(command, args, {
    env,
    input: sql,
    encoding: "utf8",
    timeout: 12000,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const reporter = randomUUID();
const reportTask = randomUUID();
const asReporter = `set local role authenticated; set local request.jwt.claim.sub = '${reporter}';`;
// Schedule entries clip periods, so a change a few seconds ahead creates a
// period boundary at a precise instant.
const cutoff = new Date(Date.now() + 3000).toISOString();
const laterCutoff = new Date(Date.now() + 12000).toISOString();
query(`begin;
  insert into auth.users(id, email) values ('${reporter}', '${reporter}@example.com');
  update public.profiles set created_at = now() - interval '30 days',
    reporting_timezone_schedule = jsonb_build_array(
      jsonb_build_object('timezone', 'Asia/Kuala_Lumpur', 'effective_at', '-infinity'),
      jsonb_build_object('timezone', 'UTC', 'effective_at', '${cutoff}'),
      jsonb_build_object('timezone', 'Asia/Tokyo', 'effective_at', '${laterCutoff}'))
    where user_id = '${reporter}';
  insert into public.tasks(id, owner_id, title) values ('${reportTask}', '${reporter}', 'Report fixture');
  commit;`);
// The report for the period ending at a schedule boundary.
const reportAt = (instant) =>
  `public.get_my_report('${instant}'::timestamptz - interval '1 microsecond')`;

try {
  // A writer takes its history timestamp before the cutoff and commits after
  // it. Finalization waits for the writer's profile lock and includes it.
  const finalized = await raced(
    asReporter +
      `select public.transition_task('${reportTask}', 1, 'completed'); select pg_sleep(4)`,
    asReporter + `select ${reportAt(cutoff)}->'metrics'->>'completed_activity'`,
  );
  assert.equal(finalized, "1");
  // The writer's completion was timestamped before the cutoff it waited across.
  query(`do $$ begin
    assert (select occurred_at < '${cutoff}' from public.task_history
      where task_id = '${reportTask}' and revision = 2);
  end $$;`);
  assert.equal(
    value(`select metrics->>'completed_activity' from public.weekly_reports
      where owner_id = '${reporter}' and period_end = '${cutoff}'`),
    "1",
  );

  // A transaction that began before finalization inserts a task due inside the
  // finalized period afterwards. Its history is stamped after the cutoff, so a
  // recomputation still matches the stored snapshot.
  const { holder: early, closed: earlyClosed } = await startHolder("select now()");
  try {
    while (Date.now() < Date.parse(laterCutoff) + 500) await pause(200);
    value(`begin; ${asReporter} select ${reportAt(laterCutoff)}; commit;`);
    early.stdin.end(
      `${asReporter} insert into public.tasks(title, due_at) values ('Late insert', '${laterCutoff}'::timestamptz - interval '1 second'); commit;\n`,
    );
    assert.equal(await earlyClosed, 0);
  } finally {
    early.kill();
    await earlyClosed;
  }
  query(`do $$
  declare
    stored jsonb := (select metrics from public.weekly_reports
      where owner_id = '${reporter}' and period_end = '${laterCutoff}');
  begin
    assert (select h.occurred_at >= '${laterCutoff}' from public.task_history h
      join public.tasks t on t.id = h.task_id where t.title = 'Late insert' and h.revision = 1);
    assert unitools_private.period_metrics('${reporter}', '${cutoff}', '${laterCutoff}', '${laterCutoff}', 'UTC') = stored;
    assert (stored->>'due')::int = 0;
  end $$;`);

  // Finalization and timezone scheduling serialize on the profile lock in both
  // orders, and scheduling never reaches back into a finalized period.
  const pastInstant = `now() - interval '20 days'`;
  await concurrent(
    asReporter + `select public.set_profile_timezone('Europe/London')`,
    asReporter + `select public.get_my_report(${pastInstant})`,
  );
  await concurrent(
    asReporter + `select public.get_my_report(${pastInstant})`,
    asReporter + `select public.set_profile_timezone('Asia/Kuala_Lumpur')`,
  );
  query(`do $$ begin
    assert (select min((e->>'effective_at')::timestamptz) from public.profiles p
        cross join lateral jsonb_array_elements(p.reporting_timezone_schedule) e
        where p.user_id = '${reporter}' and (e->>'effective_at')::timestamptz > now())
      > (select max(period_end) from public.weekly_reports where owner_id = '${reporter}');
  end $$;`);

  // Two finalizations of one period store a single snapshot.
  const racedInstant = `now() - interval '13 days'`;
  const second = await raced(
    asReporter + `select public.get_my_report(${racedInstant})`,
    asReporter + `select public.get_my_report(${racedInstant})->>'status'`,
  );
  assert.equal(second, "final");
  query(`do $$ begin
    assert (select count(*) from public.weekly_reports r where r.owner_id = '${reporter}'
      and r.period_start = (select p.period_start from unitools_private.reporting_period('${reporter}', ${racedInstant}) p)) = 1;
  end $$;`);

  // Finalization refuses snapshots that would predate the profile lock.
  query(
    `begin isolation level repeatable read; ${asReporter} select public.get_my_report(now() - interval '6 days'); rollback;`,
    "0A000",
  );
  console.log(
    "Report finalization ordering, late inserts, scheduling, races and isolation checks passed.",
  );
} finally {
  query(`delete from auth.users where id = '${reporter}';`);
}
query(`do $$ begin
  assert not exists (select 1 from public.weekly_reports where owner_id = '${reporter}');
end $$;`);
console.log("Report account deletion cascade check passed.");

query(readFileSync(new URL("email.sql", import.meta.url), "utf8"));
console.log(
  "Email consent, report parity, scheduling, retries, leases, permissions and retention checks passed.",
);

// Committed email fixtures for cross-session checks, using the week ending
// Monday 2026-11-09 in Kuala Lumpur and explicit instants.
const mailers = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const mailAt = `'2026-11-09 08:05+08'::timestamptz`;
query(`begin;
  insert into auth.users(id, email, email_confirmed_at) values
    ('${mailers[0]}', '${mailers[0]}@example.com', now()),
    ('${mailers[1]}', '${mailers[1]}@example.com', now());
  update public.profiles set created_at = '2026-10-01 00:00+00', weekly_email_enabled = true
    where user_id in ('${mailers[0]}', '${mailers[1]}');
  select unitools_private.schedule_report_email(id, '2026-11-09 08:00+08')
    from unnest(array['${mailers[0]}', '${mailers[1]}']::uuid[]) id;
  commit;`);
const runToken = () => value(`select unitools_private.issue_report_email_run(${mailAt})`);
const lease = (owner) =>
  value(
    `select id || ',' || lease_token from public.email_deliveries where owner_id = '${owner}'`,
  ).split(",");
const prepare = (owner) => {
  const [id, token] = lease(owner);
  return `select unitools_private.prepare_report_email_at('${id}', '${token}',
    sha256('request-${owner}'::bytea), sha256('unsubscribe-${owner}'::bytea), ${mailAt})`;
};
try {
  // Two senders claim at once. Each gets a different email and neither waits.
  const first = runToken();
  const second = runToken();
  const { holder, closed } = await startHolder(
    `select delivery_id from unitools_private.claim_report_emails_at('${first}', 1, ${mailAt})`,
  );
  try {
    const other = value(
      `set lock_timeout = '2s'; select delivery_id from unitools_private.claim_report_emails_at('${second}', 1, ${mailAt})`,
    );
    assert.match(other, /^[0-9a-f-]{36}$/);
    holder.stdin.end("commit;\n");
    assert.equal(await closed, 0);
  } finally {
    holder.kill();
    await closed;
  }
  query(`do $$ begin
    assert (select count(distinct id) from public.email_deliveries
      where owner_id in ('${mailers[0]}', '${mailers[1]}') and status = 'claimed' and attempts = 1) = 2;
  end $$;`);

  // An opt-out that commits first makes the pre-send check wait, then cancel.
  const optOut = (owner) =>
    `update public.profiles set weekly_email_enabled = false where user_id = '${owner}'`;
  const prepareFirst = prepare(mailers[0]);
  await concurrent(optOut(mailers[0]), prepareFirst);
  assert.equal(value(prepareFirst), "f");
  assert.equal(
    value(
      `select status || ':' || status_reason from public.email_deliveries where owner_id = '${mailers[0]}'`,
    ),
    "cancelled:consent_withdrawn",
  );

  // A pre-send check that passes first makes the opt-out wait. The opt-out then
  // cannot recall the claimed email: the documented race once a send starts.
  const prepareSecond = prepare(mailers[1]);
  await concurrent(prepareSecond, optOut(mailers[1]));
  query(optOut(mailers[1]));
  const [secondId, secondLease] = lease(mailers[1]);
  assert.equal(
    value(
      `select unitools_private.complete_report_email_at('${secondId}', '${secondLease}', 'accepted', 'msg-race', ${mailAt})`,
    ),
    "t",
  );
  assert.equal(
    value(`select status from public.email_deliveries where owner_id = '${mailers[1]}'`),
    "accepted",
  );

  // The scheduler's finalizer has the same isolation requirement.
  query(
    `begin isolation level repeatable read; select unitools_private.finalize_report_for('${mailers[1]}', '2026-11-05 12:00+08'); rollback;`,
    "0A000",
  );
  // Unsubscribing changes data, so a read-only (GET) request cannot do it.
  query(
    `begin read only; select public.unsubscribe_report_emails(repeat('0', 64)); rollback;`,
    "25006",
  );
  console.log(
    "Email claim races, opt-out ordering and read-only unsubscribe checks passed.",
  );

  // The scheduler reads consent before it takes the profile lock. An opt-out
  // that commits while the scheduler waits for that lock still leaves a queued
  // email, because the opt-out ran before the email existed. Consent is
  // rechecked at claim and before sending, so the email follows the student's
  // choice at send time: cancelled if they stay out, sent if they opt back in.
  for (const owner of [mailers[2], mailers[3]]) {
    query(`begin;
      insert into auth.users(id, email, email_confirmed_at) values ('${owner}', '${owner}@example.com', now());
      update public.profiles set created_at = '2026-10-01 00:00+00', weekly_email_enabled = true
        where user_id = '${owner}';
      commit;`);
    const queued = await raced(
      `update public.profiles set weekly_email_enabled = false where user_id = '${owner}'`,
      `select unitools_private.schedule_report_email('${owner}', '2026-11-09 08:00+08') is not null`,
    );
    assert.equal(queued, "t");
    assert.equal(
      value(`select status from public.email_deliveries where owner_id = '${owner}'`),
      "scheduled",
    );
  }
  // mailers[3] opts back in before the sender runs.
  query(
    `update public.profiles set weekly_email_enabled = true where user_id = '${mailers[3]}'`,
  );
  const resumed = value(
    `select string_agg(recipient, ',') from unitools_private.claim_report_emails_at('${runToken()}', 25, ${mailAt})`,
  );
  assert.equal(resumed, `${mailers[3]}@example.com`);
  assert.equal(
    value(
      `select status || ':' || status_reason from public.email_deliveries where owner_id = '${mailers[2]}'`,
    ),
    "cancelled:consent_withdrawn",
  );
  console.log("Scheduler consent-before-lock opt-out and re-opt-in checks passed.");
} finally {
  query(`delete from auth.users where id in ('${mailers.join("', '")}');`);
}
query(`do $$ begin
  assert not exists (select 1 from public.email_deliveries
    where owner_id in ('${mailers.join("', '")}'));
  assert not exists (select 1 from unitools_private.email_unsubscribe_tokens
    where owner_id in ('${mailers.join("', '")}'));
end $$;`);
console.log("Email account deletion cascade check passed.");
