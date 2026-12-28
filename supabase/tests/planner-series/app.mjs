// The application's own planner code, from this working tree, on a real database
// and API: weekly events, "this and later ones", conflicts and overlap warnings.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath, URL } from "node:url";
import { loadApplication, signedInAs } from "./app-loader.mjs";
import { localClients } from "./clients.mjs";
import { seriesSql, startApi } from "./docker.mjs";

const { FormData } = globalThis;
const same = assert.deepEqual;
const repository = fileURLToPath(new URL("../../../", import.meta.url));
const dayMs = 86400000;
const already = "These events were already saved.";

export async function app(db, results) {
  const check = (name, test) => results.check(name, test);
  let requests = 0;
  const { signedIn } = localClients(await startApi(db), () => requests++);
  const planner = await loadApplication(repository);
  const local = (at, zone) =>
    new Date(at)
      .toLocaleString("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "short" })
      .replace(" ", "T");
  const zone = "Asia/Kuala_Lumpur";

  /** Runs one step as a student, whoever else is active. */
  const as = (student, step) => signedInAs(signedIn(student), step);
  const submit = (student, values) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(values)) form.set(key, String(value));
    return as(student, () => planner.mutatePlannerEvent({}, form));
  };
  const fields = {
    title: "Fictional lecture",
    kind: "class",
    description: "",
    subject_id: "",
    starts_at: "2027-01-11T09:00",
    ends_at: "2027-01-11T11:00",
  };
  const weekly = (student, count, more = {}) => {
    const last = new Date(Date.UTC(2027, 0, 11 + (count - 1) * 7));
    return submit(student, {
      operation: "create",
      ...fields,
      repeat: "on",
      series_id: randomUUID(),
      last_date: last.toISOString().slice(0, 10),
      ...more,
    });
  };
  const target = (row) => ({
    id: row.id,
    revision: row.revision,
    series_id: row.series_id ?? "",
  });
  const later = (rows) => ({
    scope: "later",
    seen: JSON.stringify(rows.map(({ id, revision }) => ({ id, revision }))),
  });
  const edit = (student, row, more = {}) =>
    submit(student, {
      operation: "edit",
      ...target(row),
      title: row.title,
      kind: row.kind,
      description: row.description ?? "",
      subject_id: row.subject_id ?? "",
      starts_at: local(row.starts_at, zone),
      ends_at: local(row.ends_at, zone),
      ...more,
    });
  const remove = (student, row, more = {}) =>
    submit(student, { operation: "remove", ...target(row), ...more });
  const starts = (rows, timezone = zone) =>
    rows.map(({ starts_at }) => local(starts_at, timezone));
  /** One series of a new student, in its original order. */
  const start = async (count, more) => {
    const student = await db.account();
    const series_id = randomUUID();
    const saved = await weekly(student, count, { series_id, ...more });
    same(saved, { success: true, message: `${count} events saved.` });
    const rows = () => db.rows(student, series_id);
    return { student, series_id, rows };
  };

  await check("the new planner needs the migration first", async () => {
    const student = await db.account();
    await assert.rejects(as(student, () => planner.loadPlannerData("2027-01-11")));
    await db.drop(student);
  });
  await db.ok(`begin; ${seriesSql}\n; commit`);
  await pause(1500);

  await check("26 events are saved at one local time, and 27 are refused", async () => {
    const { student, rows } = await start(26);
    const stored = await rows();
    same(
      stored.map(({ series_index }) => series_index),
      Array.from({ length: 26 }, (_, index) => index + 1),
    );
    assert.ok(starts(stored).every((time) => time.endsWith("T09:00")));
    assert.ok(stored.every((row) => !row.is_time_exception));
    const refused = await weekly(student, 27);
    assert.match(refused.message, /at most 26 events/);
    same((await db.rows(student)).length, 26);
    await db.drop(student);
  });

  await check("2 and 26 events need the same number of requests", async () => {
    const counts = async (count) => {
      const student = await db.account();
      const steps = [];
      const step = async (run) => {
        requests = 0;
        const result = await run();
        assert.ok(result.success ?? result.events);
        steps.push(requests);
        return result;
      };
      await step(() => weekly(student, count));
      const rows = await db.rows(student);
      const time = { starts_at: "2027-01-11T14:00", ends_at: "2027-01-11T16:00" };
      await step(() => edit(student, rows[0], { ...later(rows), ...time }));
      const { events, series } = await step(() =>
        as(student, () => planner.loadPlannerData("2027-01-11")),
      );
      same([events.length, series.length], [1, count]);
      const now = await db.rows(student);
      await step(() => remove(student, now[0], later(now)));
      same(await db.rows(student), []);
      await db.drop(student);
      return steps;
    };
    const two = await counts(2);
    same(await counts(26), two);
    results.log(`      create, edit, load, remove: ${two.join(", ")} requests`);
  });

  await check("a repeated or simultaneous submission is saved once", async () => {
    const student = await db.account();
    const series_id = randomUUID();
    const send = () => weekly(student, 10, { series_id });
    const both = await Promise.all([send(), send()]);
    assert.ok(both.every(({ success }) => success));
    same(both.map(({ message }) => message).sort(), ["10 events saved.", already]);
    same((await send()).message, already);
    same((await db.rows(student)).length, 10);
    await db.drop(student);
  });

  await check("overlaps come only from the student's own events", async () => {
    const a = await start(26, { title: "Fictional secret" });
    const b = await db.account();
    same((await weekly(b, 26)).message, "26 events saved.");
    const { overlaps } = await weekly(b, 26, { title: "Again" });
    same(overlaps.items.length, 26);
    assert.ok(overlaps.items.every(({ title }) => title === "Fictional lecture"));
    assert.ok(!JSON.stringify(overlaps).includes("secret"));
    const { confirm } = overlaps;
    // A confirmation of one student means nothing for another.
    const stolen = await weekly(a.student, 26, { confirm });
    same([stolen.overlaps.items.length, stolen.overlaps.changed], [26, true]);
    same((await weekly(b, 26, { title: "Again", confirm })).success, true);
    // Nor can one student change or read another's series through the form.
    const rows = await a.rows();
    for (const result of [
      await edit(b, rows[0], { ...later(rows), title: "Taken" }),
      await edit(b, rows[0], { title: "Taken" }),
      await remove(b, rows[0], later(rows)),
      await remove(b, rows[0]),
    ])
      same(result.conflict, { event: null, series: [] });
    same(await a.rows(), rows);
    await db.drop(a.student, b);
  });

  await check("the approved example: removed and out-of-order events", async () => {
    const { student, rows } = await start(14);
    const first = await rows();
    const shift = (row, days) => ({
      starts_at: local(Date.parse(row.starts_at) + days * dayMs, zone),
      ends_at: local(Date.parse(row.ends_at) + days * dayMs, zone),
    });
    for (const place of [2, 14])
      same((await remove(student, first[place - 1])).success, true);
    same((await edit(student, first[3], shift(first[3], 11))).success, true);
    same((await edit(student, first[8], shift(first[8], -31))).success, true);
    const stored = await rows();
    same(
      stored.filter((row) => row.is_time_exception).map((row) => row.series_index),
      [4, 9],
    );
    const affected = stored.filter((row) => row.series_index >= 5);
    const time = { starts_at: "2027-02-08T10:00", ends_at: "2027-02-08T12:00" };
    const moved = await edit(student, affected[0], { ...later(affected), ...time });
    same(moved.message, "9 events saved.");
    const now = await rows();
    same(starts(now), [
      "2027-01-11T09:00",
      "2027-01-25T09:00",
      "2027-02-12T09:00",
      "2027-02-08T10:00",
      "2027-02-15T10:00",
      "2027-02-22T10:00",
      "2027-03-01T10:00",
      "2027-02-05T09:00",
      "2027-03-15T10:00",
      "2027-03-22T10:00",
      "2027-03-29T10:00",
      "2027-04-05T10:00",
    ]);
    // Opened again with the answer of the last save, without reloading.
    const { event, series } = moved.saved;
    const next = series.filter((row) => row.series_index >= 5);
    same((await remove(student, event, later(next))).message, "9 events removed.");
    same(starts(await rows()), starts(now.slice(0, 3)));
    await db.drop(student);
  });

  await check(
    "later events get only the changed fields, and exact times stay",
    async () => {
      const { student, rows } = await start(5);
      // Written directly, with a precision the form cannot show.
      await db.ok(`update public.planner_events
      set ends_at = ends_at + interval '1.234567 seconds', description = 'Quiz'
      where owner_id = '${student}' and series_index in (2, 4)`);
      const before = await rows();
      const values = { ...later(before.slice(1)), title: "Fictional room B2 📚" };
      same((await edit(student, before[1], values)).message, "4 events saved.");
      const after = await rows();
      const times = (row) => [row.starts_at, row.ends_at, row.series_starts_at];
      same(after.map(times), before.map(times));
      same(
        after.map(({ title }) => title === values.title),
        [false, true, true, true, true],
      );
      same(
        after.map(({ description }) => description),
        before.map(({ description }) => description),
      );
      await db.drop(student);
    },
  );

  await check(
    "stale edits and removals write nothing and return the newer events",
    async () => {
      const { student, rows } = await start(6);
      const seen = await rows();
      same((await edit(student, seen[3], { title: "Changed elsewhere" })).success, true);
      same((await remove(student, seen[5])).success, true);
      const stored = await rows();
      const values = { ...later(seen.slice(1)), title: "Stale" };
      for (const result of [
        await edit(student, seen[1], values),
        await remove(student, seen[1], values),
        await edit(student, seen[3], { title: "Stale" }),
        await remove(student, seen[3]),
      ]) {
        assert.ok(!result.success);
        same(result.conflict.series.length, 5);
      }
      same(await rows(), stored);
      await db.drop(student);
    },
  );

  await check(
    "of two simultaneous edits of later events, one wins completely",
    async () => {
      const { student, rows } = await start(26);
      const seen = await rows();
      const send = (title) => edit(student, seen[0], { ...later(seen), title });
      const both = await Promise.all([send("First"), send("Second")]);
      same(both.filter(({ success }) => success).length, 1);
      same(both.filter(({ conflict }) => conflict?.series.length === 26).length, 1);
      same(new Set((await rows()).map(({ title }) => title)).size, 1);
      assert.ok((await rows()).every(({ revision }) => revision === 2));
      await db.drop(student);
    },
  );

  await check("a series keeps its local time across daylight saving", async () => {
    const student = await db.account();
    const london = "Europe/London";
    await db.ok(
      `update public.profiles set timezone = '${london}' where user_id = '${student}'`,
    );
    const series_id = randomUUID();
    const spring = {
      series_id,
      starts_at: "2027-03-07T09:00",
      ends_at: "2027-03-07T11:00",
      last_date: "2027-04-25",
    };
    same((await weekly(student, 8, spring)).message, "8 events saved.");
    const rows = await db.rows(student, series_id);
    assert.ok(starts(rows, london).every((time) => time.endsWith("T09:00")));
    const night = { starts_at: "2027-03-07T01:30", ends_at: "2027-03-07T03:00" };
    const skipped = { ...spring, ...night, series_id: randomUUID() };
    assert.match((await weekly(student, 8, skipped)).message, /On Sun 28 Mar 2027/);
    same((await db.rows(student)).length, 8);
    await db.drop(student);
  });

  await check("a week with several long series loads every event in pages", async () => {
    const student = await db.account();
    for (let hour = 10; hour < 15; hour++) {
      const time = {
        starts_at: `2027-01-11T${hour}:00`,
        ends_at: `2027-01-11T${hour + 1}:00`,
      };
      same((await weekly(student, 26, time)).success, true);
    }
    requests = 0;
    const { events, series } = await as(student, () =>
      planner.loadPlannerData("2027-02-08"),
    );
    same([events.length, series.length], [5, 130]);
    same(new Set(series.map(({ id }) => id)).size, 130);
    // Timezone, events, deadlines, subjects, and two pages of series rows.
    same(requests, 6);
    await db.drop(student);
  });

  await check("single events work as before", async () => {
    const student = await db.account();
    const create = () => submit(student, { operation: "create", ...fields });
    same((await create()).message, "Event saved.");
    const [row] = await db.rows(student);
    same([row.series_id, row.is_time_exception], [null, false]);
    assert.ok((await create()).overlaps);
    const saved = await edit(student, row, { title: "Renamed" });
    same([saved.saved.event.title, saved.saved.event.revision], ["Renamed", 2]);
    assert.ok((await edit(student, row, { title: "Stale" })).conflict);
    same((await remove(student, saved.saved.event)).message, "Event removed.");
    same(await db.rows(student), []);
    await db.drop(student);
  });
}
