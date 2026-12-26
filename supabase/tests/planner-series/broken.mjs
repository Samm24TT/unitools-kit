// Negative controls: each breaks one rule of the migration. The rules or
// concurrency suite must notice every one of them.
import assert from "node:assert/strict";
import { concurrency } from "./concurrency.mjs";
import { Results } from "./database.mjs";
import { rollbackSql, seriesSql } from "./docker.mjs";
import { rules } from "./rules.mjs";

/** The migration with some text replaced everywhere it occurs. */
const without = (...pairs) =>
  pairs.reduce((sql, [text, replacement = ""]) => {
    assert.ok(sql.includes(text), `Not in the migration: ${text}`);
    return sql.replaceAll(text, replacement);
  }, seriesSql);
const functions = ["create", "update", "remove"]
  .map((verb) => `public.${verb}_planner_series(uuid, jsonb)`)
  .join(", ");
const distinct = (list) =>
  `(select count(distinct (item->>'id')::uuid) from jsonb_array_elements(${list}) item) <> expected`;
const slotColumns = (row) =>
  `${row}.starts_at, ${row}.ends_at,\n      ${row}.series_starts_at, ${row}.series_ends_at)`;

const versions = {
  "an exception mark stored by hand": without([
    seriesSql.match(/generated always as \([\s\S]*?\) stored/)[0],
    "default false",
  ]),
  "revisions not compared": without([" and e.revision = c.revision"]),
  "incomplete updates and removals accepted": without(
    ["saved <> expected", "false"],
    ["removed <> expected", "false"],
  ),
  "an incomplete new series accepted": without([
    "saved <> jsonb_array_length(occurrences)",
    "false",
  ]),
  "a repeated submission not refused first": without([
    "where owner_id = (select auth.uid()) and series_id = new_series_id)",
    "where false)",
  ]),
  "duplicate ids not refused": without(
    [distinct("changes"), "false"],
    [distinct("targets"), "false"],
  ),
  "a new slot that keeps the revision": without(
    [slotColumns("new"), "new.starts_at, new.ends_at)"],
    [slotColumns("old"), "old.starts_at, old.ends_at)"],
  ),
  "27 places": without([
    "series_index between 1 and 26",
    "series_index between 1 and 27",
  ]),
  "27 events in one call": without(["not between 2 and 26", "not between 2 and 27"]),
  "places not unique": without(["create unique index", "create index"]),
  "slots not checked": without(["and series_ends_at > series_starts_at"]),
  "membership that can change": without([
    "update (series_starts_at",
    "update (series_id, series_starts_at",
  ]),
  "functions open to everyone": `${seriesSql}\ngrant execute on function ${functions} to public;`,
  "functions that skip row-level security and the owner filter": without(
    ["security invoker", "security definer"],
    ["e.owner_id = (select auth.uid()) and "],
  ),
  // Removing only one of these two changes nothing: they take the same lock.
  "neither profile lock": `${without([
    "deletion_requested_at is null for update;",
    "deletion_requested_at is null;",
  ])}\nalter table public.planner_events disable trigger serialize_planner_writes;`,
};

export async function broken(...args) {
  const results = args.pop();
  const queue = Object.entries(versions);
  const cleanUp = `delete from auth.users; ${rollbackSql.replace("drop index ", "drop index if exists ")}
    alter table public.planner_events enable trigger serialize_planner_writes`;
  const work = async (db) => {
    for (let next; (next = queue.shift());) {
      const [name, sql] = next;
      await results.check(`notices ${name}`, async () => {
        await db.ok(`begin; ${sql}\n; commit`);
        const found = [];
        for (const suite of [rules, concurrency]) {
          const outcome = new Results(name, { stop: true, quiet: true });
          await suite(db, outcome);
          found.push(...outcome.failures);
          if (found.length) break;
        }
        await db.ok(`begin; ${cleanUp}\n; commit`);
        assert.ok(found.length, "Every test passed");
        results.log(`      by: ${found[0]}`);
      });
    }
  };
  await Promise.all(args.map(work));
}
