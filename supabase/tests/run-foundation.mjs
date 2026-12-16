import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import console from "node:console";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import process from "node:process";
import { clearTimeout, setTimeout } from "node:timers";
import { URL } from "node:url";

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
