// The real API server: released application versions before, during and after
// the migration, the three functions, and direct calls that try to go further.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { Buffer } from "node:buffer";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath, URL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { loadApplication } from "./app-loader.mjs";
import { change, occurrences, target } from "./database.mjs";
import { rollbackSql, seriesSql, startApi } from "./docker.mjs";
import { plannerState } from "./migration.mjs";

const { fetch, FormData, AbortController } = globalThis;
const same = assert.deepEqual;
const repository = fileURLToPath(new URL("../../../", import.meta.url));
/** The production deployment, and M7A-01, the last version without series. */
const releases = {
  M6: "36c733f6a9f636916b909c5841567aebad116595",
  "M7A-01": "4b997b5e7878be924ad4bc521934358b9dce25bb",
};

/** Checks out the released `src` folders and loads their planner code. */
async function loadReleases(folder) {
  const apps = [];
  for (const [name, commit] of Object.entries(releases)) {
    const source = mkdtempSync(join(folder, "app-"));
    const archive = execFileSync(
      "git",
      ["-C", repository, "archive", "--format=tar", commit, "src"],
      { maxBuffer: 1 << 28 },
    );
    execFileSync("tar", ["-x"], { cwd: source, input: archive });
    apps.push([name, await loadApplication(source)]);
  }
  return apps;
}

export async function api(db, results) {
  const check = (name, test) => results.check(name, test);
  const { origin, secret } = await startApi(db);
  const folder = mkdtempSync(join(tmpdir(), "unitools-series-app-"));
  try {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const token = (sub, role, lifetime = 3600) => {
      const exp = Math.floor(Date.now() / 1000) + lifetime;
      const text = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub, role, exp })}`;
      return `${text}.${createHmac("sha256", secret).update(text).digest("base64url")}`;
    };
    let requests = 0;
    /** The application's own client library, signed in as one student. */
    const signedIn = (sub) => {
      const client = createClient(origin, "sb_publishable_fictional_local_key", {
        accessToken: async () => token(sub, "authenticated"),
        global: {
          fetch: (url, options) => {
            requests++;
            return fetch(String(url).replace("/rest/v1", ""), options);
          },
        },
      });
      // The application also asks its client who is signed in.
      const auth = {
        getClaims: async () => ({ data: { claims: { sub } }, error: null }),
      };
      return Object.defineProperty(client, "auth", { value: auth });
    };
    /** One plain HTTP request, as anyone can send it. */
    const send = async (
      method,
      path,
      { sub, role = "authenticated", bearer, body } = {},
    ) => {
      const authorization =
        bearer ?? (sub || role === "service_role" ? token(sub, role) : null);
      const response = await fetch(origin + path, {
        method,
        headers: {
          "content-type": "application/json",
          prefer: "return=representation",
          ...(authorization ? { authorization: `Bearer ${authorization}` } : {}),
        },
        body: body && JSON.stringify(body),
      });
      const result = await response.json().catch(() => null);
      return { status: response.status, code: result?.code, result };
    };

    const a = await db.account();
    const b = await db.account();
    const subject = await db.subject(a);
    const clientA = signedIn(a);
    const fields = {
      kind: "class",
      title: "Fictional lecture",
      description: "",
      subject_id: subject,
      starts_at: "2027-01-04T09:00",
      ends_at: "2027-01-04T11:00",
    };
    const submit = async (app, values) => {
      globalThis.seriesTestClient = clientA;
      const form = new FormData();
      for (const [key, value] of Object.entries(values)) form.set(key, String(value));
      return app.mutatePlannerEvent({}, form);
    };
    const week = async (app, date) => {
      globalThis.seriesTestClient = clientA;
      return (await app.loadPlannerData(date)).events;
    };
    const apps = await loadReleases(folder);

    /** Every planner operation of each release, through its own code. */
    const releasesWork = async (schema) => {
      for (const [name, app] of apps)
        await check(`${name} works ${schema}`, async () => {
          const title = `Lecture ${randomUUID()}`;
          const find = async () =>
            (await week(app, "2027-01-04")).find((event) => event.title === title);
          const saved = await submit(app, { operation: "create", ...fields, title });
          assert.equal(saved.message, "Event saved.");
          const { id, revision } = await find();
          const edit = { operation: "edit", id, revision, ...fields, title };
          const moved = { starts_at: "2027-01-05T09:00", ends_at: "2027-01-05T11:00" };
          assert.equal((await submit(app, { ...edit, ...moved })).success, true);
          assert.equal((await find()).revision, revision + 1);
          const stale = /changed or is unavailable/;
          assert.match((await submit(app, edit)).message, stale);
          const missing = { operation: "create", ...fields, subject_id: randomUUID() };
          assert.match((await submit(app, missing)).message, /subject is unavailable/);
          assert.ok((await app.loadSubjectEventCounts())[subject] >= 1);
          if (app.loadTodayEvents) {
            const { events } = await app.loadTodayEvents(
              new Date("2027-01-05T02:00:00Z"),
            );
            assert.ok(events.some(({ event }) => event.title === title));
          }
          const removal = { operation: "remove", id, revision: revision + 1 };
          assert.equal((await submit(app, removal)).message, "Event removed.");
          assert.match((await submit(app, removal)).message, stale);
        });
    };
    /** Applies SQL as a migration would; the API then reloads by itself. */
    const apply = async (sql) => {
      await db.ok(`begin; ${sql}\n; commit`);
      await pause(1500);
    };

    await releasesWork("before the migration");
    const before = await db.ok(plannerState);
    await apply(seriesSql);
    await releasesWork("after the migration");

    const id = randomUUID();
    const rows = () => db.rows(a, id);
    await check("a series of 26 is saved through the client library", async () => {
      const { data, error } = await clientA.rpc("create_planner_series", {
        new_series_id: id,
        occurrences: occurrences(26, { subject_id: subject }),
      });
      same([error, data], [null, 26]);
    });
    await check("the same submission again answers 409 with 23505", async () => {
      const { status, error } = await clientA.rpc("create_planner_series", {
        new_series_id: id,
        occurrences: occurrences(26),
      });
      same([status, error.code, (await rows()).length], [409, "23505", 26]);
    });
    await check("after a lost response, the repeat is recognized", async () => {
      const lost = randomUUID();
      const body = {
        new_series_id: lost,
        occurrences: occurrences(5, { title: "Resent" }),
      };
      await db.ok(`create function public.test_slow() returns trigger language plpgsql as $$
          begin perform pg_sleep(1); return null; end $$;
        create trigger zz_test_slow after insert on public.planner_events
          for each statement execute function public.test_slow()`);
      try {
        const abort = new AbortController();
        const request = clientA
          .rpc("create_planner_series", body)
          .abortSignal(abort.signal);
        await Promise.all([request, pause(500).then(() => abort.abort())]);
        assert.ok((await request).error);
        await pause(1500);
      } finally {
        await db.ok(`drop trigger zz_test_slow on public.planner_events;
          drop function public.test_slow()`);
      }
      // The server finished the save although nobody received its answer.
      same((await db.rows(a, lost)).length, 5);
      const { status, error } = await clientA.rpc("create_planner_series", body);
      same([status, error?.code, (await db.rows(a, lost)).length], [409, "23505", 5]);
    });
    await check("a stale update answers 409 once and changes nothing", async () => {
      const stored = await rows();
      requests = 0;
      const { status, error } = await clientA.rpc("update_planner_series", {
        target_series_id: id,
        changes: stored.map((row, index) =>
          change(row, { title: "Stale", revision: index === 25 ? 7 : 1 }),
        ),
      });
      same([status, error.code, requests], [409, "PT409", 1]);
      same(await rows(), stored);
    });
    await check("malformed and duplicate payloads answer 400", async () => {
      const [row] = await rows();
      for (const [name, body] of [
        ["create", { new_series_id: randomUUID(), occurrences: occurrences(27) }],
        ["create", { new_series_id: randomUUID(), occurrences: "x" }],
        ["update", { target_series_id: id, changes: [change(row), change(row)] }],
        ["remove", { target_series_id: id, targets: [target(row), target(row)] }],
      ]) {
        const { status, error } = await clientA.rpc(`${name}_planner_series`, body);
        same([status, error.code], [400, "22023"]);
      }
    });
    for (const [index, [name, app]] of apps.entries())
      await check(`${name} moves and removes single events of a series`, async () => {
        const find = async (day) =>
          (await week(app, day)).find((event) => event.title === "Fictional algebra");
        const event = await find(`2027-01-${11 + index * 14}`);
        const moved = {
          starts_at: `2027-01-${12 + index * 14}T09:00`,
          ends_at: `2027-01-${12 + index * 14}T11:00`,
        };
        const edit = {
          operation: "edit",
          ...fields,
          ...event,
          description: "",
          ...moved,
        };
        assert.equal((await submit(app, edit)).message, "Event saved.");
        const stored = (await rows()).find((row) => row.id === event.id);
        same([stored.is_time_exception, stored.revision], [true, 2]);
        const count = (await rows()).length;
        const other = await find(`2027-01-${18 + index * 7}`);
        const { id: removed, revision } = other;
        await submit(app, { operation: "remove", id: removed, revision });
        same((await rows()).length, count - 1);
      });
    await check("an update and a removal of later events", async () => {
      const later = (await rows()).slice(10);
      const updated = await clientA.rpc("update_planner_series", {
        target_series_id: id,
        changes: later.map((row) => change(row, { title: "Later" })),
      });
      same([updated.error, updated.data], [null, later.length]);
      const removed = await clientA.rpc("remove_planner_series", {
        target_series_id: id,
        targets: (await rows()).slice(20).map(target),
      });
      same([removed.error, removed.data], [null, later.length - 10]);
    });

    // Direct calls
    const [own] = await rows();
    const event = {
      title: "Direct",
      starts_at: "2027-03-01T01:00Z",
      ends_at: "2027-03-01T02:00Z",
    };
    const slot = { series_starts_at: event.starts_at, series_ends_at: event.ends_at };
    const mine = `/planner_events?id=eq.${own.id}`;
    await check("another student sees nothing and changes nothing", async () => {
      const stored = await db.rows(a);
      same(
        (await send("GET", `/planner_events?owner_id=eq.${a}`, { sub: b })).result,
        [],
      );
      for (const [method, body] of [
        ["PATCH", { title: "Taken" }],
        ["PATCH", slot],
        ["DELETE", undefined],
      ])
        same((await send(method, mine, { sub: b, body })).result, []);
      // A guess at a real event answers exactly like one that does not exist.
      const remove = (series, item) =>
        send("POST", "/rpc/remove_planner_series", {
          sub: b,
          body: { target_series_id: series, targets: [item] },
        });
      const guess = await remove(id, target(own));
      same([guess.status, guess.code], [409, "PT409"]);
      same(guess, await remove(randomUUID(), { id: randomUUID(), revision: 1 }));
      same(await db.rows(a), stored);
    });
    await check(
      "a direct insert with another account's series id stays separate",
      async () => {
        const stored = await db.rows(a);
        const body = { ...event, ...slot, series_id: id, series_index: 1 };
        same((await send("POST", "/planner_events", { sub: b, body })).status, 201);
        same(await db.rows(a), stored);
        const other = { ...body, series_index: 2, owner_id: a };
        same(
          (await send("POST", "/planner_events", { sub: b, body: other })).status,
          403,
        );
      },
    );
    await check("ENFORCED: managed fields are refused on direct writes", async () => {
      for (const body of [
        { series_id: randomUUID() },
        { series_index: 3 },
        { revision: 9 },
        { owner_id: b },
        { is_time_exception: true },
      ]) {
        const update = await send("PATCH", mine, { sub: a, body });
        const insert = await send("POST", "/planner_events", {
          sub: a,
          body: { ...event, ...body },
        });
        assert.ok([400, 403].includes(update.status), `${JSON.stringify(body)} updated`);
        assert.ok([400, 403].includes(insert.status), `${JSON.stringify(body)} inserted`);
      }
    });
    await check("ENFORCED: limits, places and slots hold for direct writes", async () => {
      const body = { ...event, ...slot, series_id: id, series_index: 27 };
      const insert = async (more) =>
        (await send("POST", "/planner_events", { sub: a, body: { ...body, ...more } }))
          .code;
      same(await insert({}), "23514");
      same(await insert({ series_index: own.series_index }), "23505");
      const backwards = {
        series_starts_at: slot.series_ends_at,
        series_ends_at: slot.series_starts_at,
      };
      same(await insert({ series_index: 26, ...backwards }), "23514");
      same((await send("PATCH", mine, { sub: a, body: backwards })).code, "23514");
    });
    await check(
      "NOT ENFORCED: a student may set an odd slot on an own event",
      async () => {
        const { status, result } = await send("PATCH", mine, { sub: a, body: slot });
        same([status, result[0].is_time_exception], [200, true]);
        same(result[0].revision, own.revision + 1);
        same([result[0].starts_at, result[0].series_id], [own.starts_at, id]);
      },
    );
    await check(
      "signed out, service role, forged and expired tokens reach nothing",
      async () => {
        const forged = `${token(a, "authenticated").slice(0, -4)}AAAA`;
        for (const [caller, statuses] of [
          [{}, [401]],
          [{ role: "service_role" }, [403]],
          [{ bearer: forged }, [401]],
          [{ bearer: token(a, "authenticated", -60) }, [401]],
        ])
          for (const [method, path, body] of [
            ["GET", "/planner_events"],
            [
              "POST",
              "/rpc/create_planner_series",
              { new_series_id: randomUUID(), occurrences: occurrences(2) },
            ],
            [
              "POST",
              "/rpc/remove_planner_series",
              { target_series_id: id, targets: [target(own)] },
            ],
          ]) {
            const { status } = await send(method, path, { ...caller, body });
            assert.ok(statuses.includes(status), `${method} ${path}: ${status}`);
          }
        const hidden = await send("POST", "/rpc/prepare_planner_event", {
          sub: a,
          body: {},
        });
        same(hidden.status, 404);
      },
    );

    await apply(rollbackSql);
    await releasesWork("after a rollback");
    await check("the rollback restored the original schema", async () => {
      const schema = (text) => text.split("\n").filter((line) => !line.startsWith("("));
      same(schema(await db.ok(plannerState)), schema(before));
    });
    await apply(seriesSql);
    await releasesWork("after applying it again");
    await db.drop(a, b);
  } finally {
    delete globalThis.seriesTestClient;
    rmSync(folder, { recursive: true, force: true });
  }
}
