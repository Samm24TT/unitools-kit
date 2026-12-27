// Planner series database suites (M7A-02). Needs Docker and local images only.
//
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON supabase/tests/planner-series/run.mjs [suite ...]
//
// Suites: rules, concurrency, migration, catalog, api, app, broken. All by default.
// Each uses its own disposable database with fictional data, side by side.
import assert from "node:assert/strict";
import console from "node:console";
import process from "node:process";
import { cleanUp, startDatabase } from "./docker.mjs";
import { Database, Results } from "./database.mjs";
import { rules } from "./rules.mjs";
import { concurrency } from "./concurrency.mjs";
import { api } from "./api.mjs";
import { app } from "./app.mjs";
import { broken } from "./broken.mjs";
import { catalog } from "./catalog.mjs";
import { cliMigration, migration } from "./migration.mjs";

const started = Date.now();
const finished = [];
async function suite(name, test, ...options) {
  const results = new Results(name);
  finished.push(results);
  const start = Date.now();
  const databases = [];
  try {
    for (const [index, option] of options.entries())
      databases.push(
        startDatabase(`${name}${index}`, option).then((started) =>
          Object.assign(new Database(started.container), started),
        ),
      );
    await test(...(await Promise.all(databases)), results);
  } catch (error) {
    results.failures.push("suite");
    results.log(`FAIL  the suite stopped: ${error.stack}`);
  } finally {
    for (const database of await Promise.allSettled(databases))
      await database.value?.main.end();
    results.seconds = Math.round((Date.now() - start) / 1000);
  }
}
const old = { series: false };
// The negative controls come last, so they do not slow the timing-sensitive tests.
const groups = [
  {
    rules: () => suite("rules", rules, {}),
    concurrency: () => suite("concurrency", concurrency, {}),
    migration: () =>
      Promise.all([
        suite("migration", migration, old),
        suite("cli", cliMigration, { ...old, publish: true }),
      ]),
    catalog: () => suite("catalog", catalog, { auth: true }),
    api: () => suite("api", api, { ...old, auth: true }),
    app: () => suite("app", app, { ...old, auth: true }),
  },
  { broken: () => suite("broken", broken, old, old, old, old) },
];
const names = groups.flatMap(Object.keys);
const chosen = process.argv.length > 2 ? process.argv.slice(2) : names;
assert.ok(
  chosen.every((name) => names.includes(name)),
  `Suites: ${names.join(", ")}`,
);
process.once("SIGINT", () => cleanUp().finally(() => process.exit(130)));
try {
  for (const group of groups)
    await Promise.all(
      Object.entries(group).map(([name, start]) => chosen.includes(name) && start()),
    );
} finally {
  await cleanUp();
}
for (const { suite, passed, failures, seconds } of finished)
  console.log(`${suite}: ${passed} passed, ${failures.length} failed (${seconds} s)`);
console.log(`Finished in ${Math.round((Date.now() - started) / 1000)} s; nothing left.`);
process.exitCode = finished.some(({ failures }) => failures.length) ? 1 : 0;
