// Sessions, fictional data and result reporting for the planner series suites.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import console from "node:console";
import { randomUUID } from "node:crypto";
import { clearTimeout, setTimeout } from "node:timers";
import { setTimeout as pause } from "node:timers/promises";

const literal = (value) => `'${String(value).replace(/'/g, "''")}'`;
const jsonb = (value) => `${literal(JSON.stringify(value))}::jsonb`;
export const as = (owner) =>
  `set local role authenticated; set local request.jwt.claim.sub = '${owner}';`;
/** One transaction, as a signed-in student through the API's database role. */
export const tx = (owner, body) => `begin; ${as(owner)} ${body}; commit;`;
export const create = (id, items) =>
  `select public.create_planner_series(${id === null ? "null" : literal(id)}, ${jsonb(items)})`;
export const update = (id, items) =>
  `select public.update_planner_series(${literal(id)}, ${jsonb(items)})`;
export const remove = (id, items) =>
  `select public.remove_planner_series(${literal(id)}, ${jsonb(items)})`;

const week = 7 * 86400000;
const firstClass = Date.parse("2027-01-04T01:00:00Z");
const iso = (value) => new Date(value).toISOString();
/** The payload for `count` weekly two-hour classes. */
export const occurrences = (count, more = {}) =>
  Array.from({ length: count }, (_, index) => ({
    kind: "class",
    title: "Fictional algebra",
    description: null,
    subject_id: null,
    starts_at: iso(firstClass + index * week),
    ends_at: iso(firstClass + index * week + 7200000),
    ...more,
  }));
/** The payload that writes a stored row back unchanged, apart from `more`. */
export const change = (row, more = {}) => ({
  id: row.id,
  revision: row.revision,
  kind: row.kind,
  title: row.title,
  description: row.description,
  subject_id: row.subject_id,
  starts_at: iso(row.starts_at),
  ends_at: iso(row.ends_at),
  series_starts_at: iso(row.series_starts_at),
  series_ends_at: iso(row.series_ends_at),
  ...more,
});
export const target = ({ id, revision }) => ({ id, revision });

/** A real database session that stays open, with its own transaction and locks. */
export class Session {
  constructor(container, name = "session") {
    this.name = name;
    this.text = { out: "", err: "" };
    this.child = spawn(
      "docker",
      ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres"].concat([
        "-X",
        "-w",
        "-qAt",
        "-v",
        "VERBOSITY=verbose",
      ]),
      { stdio: "pipe" },
    );
    for (const [stream, key] of [
      [this.child.stdout, "out"],
      [this.child.stderr, "err"],
    ])
      stream.on("data", (data) => {
        this.text[key] += data;
        this.wake?.();
      });
    this.child.stdin.on("error", () => {});
    this.closed = new Promise((resolve) =>
      this.child.once("close", () => {
        this.ended = true;
        this.wake?.();
        resolve();
      }),
    );
  }
  /** Runs SQL. Resolves to its output and the SQLSTATE of its first error. */
  run(sql) {
    const mark = `done-${randomUUID()}`;
    this.child.stdin.write(`${sql};\n\\echo ${mark}\n\\warn ${mark}\n`);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`${this.name} timed out: ${sql.slice(0, 100)}`)),
        30000,
      );
      this.wake = () => {
        const finished = ["out", "err"].every((key) => this.text[key].includes(mark));
        if (!finished && !this.ended) return;
        clearTimeout(timer);
        this.wake = undefined;
        const { out, err } = this.text;
        this.text = { out: "", err: "" };
        resolve({
          out: out.split(mark)[0].trim(),
          err: err.split(mark)[0].trim(),
          state: err.match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1],
        });
      };
      this.wake();
    });
  }
  async begin(owner) {
    this.pid = (await this.run("select pg_backend_pid()")).out;
    await this.run(`begin; ${owner ? as(owner) : ""}`);
  }
  async end() {
    this.child.stdin.end();
    await this.closed;
  }
}

/** One disposable database and the fictional accounts made in it. */
export class Database {
  constructor(container) {
    this.container = container;
    this.main = new Session(container, "main");
  }
  sql(text) {
    return this.main.run(text);
  }
  async ok(text) {
    const result = await this.sql(text);
    assert.ok(!result.state && !this.main.ended, result.err || "The session ended");
    return result.out;
  }
  async fails(text, ...states) {
    const result = await this.sql(text);
    assert.ok(
      states.includes(result.state),
      result.err || `Expected ${states}, but it succeeded: ${result.out}`,
    );
  }
  async account() {
    const id = randomUUID();
    await this.ok(
      `insert into auth.users(id, email) values ('${id}', '${id}@example.com')`,
    );
    return id;
  }
  async subject(owner) {
    const id = randomUUID();
    await this.ok(
      `insert into public.subjects(id, owner_id, name) values ('${id}', '${owner}', 'Fictional subject')`,
    );
    return id;
  }
  /** Saves a series as its owner and returns its id. */
  async series(owner, count, more) {
    const id = randomUUID();
    await this.ok(tx(owner, create(id, occurrences(count, more))));
    return id;
  }
  /** Stored events in order, whatever row-level security would show. */
  async rows(owner, id) {
    const only = id ? `and series_id = '${id}'` : "";
    return JSON.parse(
      await this.ok(
        `select coalesce(json_agg(e order by series_index, id), '[]') from public.planner_events e
         where owner_id = '${owner}' ${only}`,
      ),
    );
  }
  drop(...owners) {
    return this.ok(
      `delete from auth.users where id in (${owners.map((id) => `'${id}'`).join()})`,
    );
  }
  /** Waits until a session is really blocked. Returns the sessions blocking it. */
  async blockers(pid) {
    for (let i = 0; i < 150; i++) {
      const out = await this.ok(
        `select array_to_string(pg_blocking_pids(pid), ',') from pg_stat_activity
         where pid = ${pid} and wait_event_type = 'Lock'`,
      );
      if (out) return out.split(",");
      await pause(20);
    }
    throw new Error("The session never waited for a lock");
  }
}

/** Collects the results of one suite. `stop` ends it at the first failure. */
export class Results {
  constructor(suite, { stop = false, quiet = false } = {}) {
    Object.assign(this, { suite, stop, quiet, passed: 0, failures: [] });
  }
  log(line) {
    if (!this.quiet) console.log(`[${this.suite}] ${line}`);
  }
  async check(name, test) {
    if (this.stop && this.failures.length) return;
    try {
      await test();
      this.passed++;
      this.log(`ok    ${name}`);
    } catch (error) {
      this.failures.push(name);
      const detail = String(error.message).split("\n").slice(0, 8).join("\n      ");
      this.log(`FAIL  ${name}\n      ${detail}`);
    }
  }
}
