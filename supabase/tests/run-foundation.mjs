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
const args = ["-X", "-w", "-qAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=sqlstate"];

function query(sql, expectedError) {
  const result = spawnSync("psql", args, {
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

async function concurrent(holderSql, contenderSql) {
  const holder = spawn("psql", args, { env, stdio: ["pipe", "pipe", "pipe"] });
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
    query(`begin; set local lock_timeout = '400ms'; ${contenderSql}; rollback;`, "55P03");
    holder.stdin.end("commit;\n");
    assert.equal(await closed, 0);
  } finally {
    holder.kill();
    await closed;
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
