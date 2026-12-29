import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mutatePlannerEvent } from "@/app/planner/actions";
import { signedOut } from "@/lib/supabase/errors";
import type { PlannerEvent } from "@/lib/planner";
import { PlannerDatabase } from "./planner-database";

const { taskClient, revalidate } = vi.hoisted(() => ({
  taskClient: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("server-only", () => ({}));
// Only sign-in and the profile are replaced: the real queries run.
vi.mock("@/lib/task-data", async (original) => ({
  ...(await original<typeof import("@/lib/task-data")>()),
  taskClient,
  taskTimezone: async () => "Asia/Kuala_Lumpur",
}));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));

const owner = "26135c3a-208d-4441-ac4c-1194d6faeb30";
const stranger = "9d7c0000-0000-4000-8000-0000000000b2";
const subject = "5ab1ec70-0000-4000-8000-0000000000f0";
let db: PlannerDatabase;

beforeEach(() => {
  vi.resetAllMocks();
  db = new PlannerDatabase();
  taskClient.mockImplementation(async () => db.signedIn(owner));
});

function submit(values: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries({
    title: "Fictional lecture",
    kind: "class",
    description: "",
    subject_id: "",
    starts_at: "2027-01-11T09:00",
    ends_at: "2027-01-11T11:00",
    ...values,
  }))
    form.set(name, value);
  return mutatePlannerEvent({}, form);
}
const create = (values: Record<string, string> = {}) =>
  submit({ operation: "create", ...values });
const weekly = (last_date: string, values: Record<string, string> = {}) =>
  create({ repeat: "on", series_id: randomUUID(), last_date, ...values });
const target = (event: PlannerEvent) => ({
  id: event.id,
  revision: String(event.revision),
  series_id: event.series_id ?? "",
});
const minute = (instant: string) =>
  new Date(Date.parse(instant) + 8 * 3600000).toISOString().slice(0, 16);
/** The form as it opens for a stored event, with the student's changes. */
const edit = (event: PlannerEvent, values: Record<string, string> = {}) =>
  submit({
    operation: "edit",
    ...target(event),
    title: event.title,
    kind: event.kind,
    description: event.description ?? "",
    subject_id: event.subject_id ?? "",
    starts_at: minute(event.starts_at),
    ends_at: minute(event.ends_at),
    ...values,
  });
const remove = (event: PlannerEvent, values: Record<string, string> = {}) =>
  submit({ operation: "remove", ...target(event), ...values });
/** "This and later ones", with the events the form showed. */
const later = (events: PlannerEvent[]) => ({
  scope: "later",
  seen: JSON.stringify(events.map(({ id, revision }) => ({ id, revision }))),
});
const own = () => db.rows.filter((row) => row.owner_id === owner);
const titles = () => own().map(({ title }) => title);
const starts = () => own().map(({ starts_at }) => minute(starts_at));
const copy = () => structuredClone(db.rows);

describe("single events", () => {
  it("denies changes without a verified identity", async () => {
    taskClient.mockResolvedValue(null);
    expect(await create()).toEqual({ message: signedOut });
    expect(revalidate).not.toHaveBeenCalled();
  });

  it("creates events with only the allowlisted fields and UTC instants", async () => {
    const insert = vi.fn();
    const session = db.signedIn(owner);
    taskClient.mockResolvedValue({
      ...session,
      client: {
        ...session.client,
        from: (table: string) => {
          const builder = session.client.from(table);
          return {
            ...builder,
            insert: (values: object) => {
              insert(table, values);
              return builder.insert(values);
            },
          };
        },
      },
    });
    expect(
      await create({
        kind: "study",
        starts_at: "2026-12-14T09:00",
        ends_at: "2026-12-14T10:30",
        owner_id: stranger,
        revision: "42",
        created_at: "2000-01-01T00:00:00Z",
        series_id: randomUUID(),
        series_index: "3",
      }),
    ).toEqual({ success: true, message: "Event saved." });
    expect(insert.mock.calls).toEqual([
      [
        "planner_events",
        {
          kind: "study",
          title: "Fictional lecture",
          description: null,
          subject_id: null,
          starts_at: "2026-12-14T01:00:00.000Z",
          ends_at: "2026-12-14T02:30:00.000Z",
        },
      ],
    ]);
    expect(revalidate).toHaveBeenCalledWith("/planner");
  });

  it("refuses invalid input without any request", async () => {
    expect(await create({ ends_at: "2027-01-18T09:01" })).toEqual({
      message: "An event can last at most 7 days (168 hours).",
    });
    expect(db.requests).toEqual([]);
  });

  it("scopes edits to the verified owner, id and expected revision", async () => {
    const event = db.add(owner, { title: "Fictional lecture" });
    const result = await edit(event, { title: "Fictional lab" });
    expect(result).toMatchObject({ success: true, message: "Event saved." });
    expect(result.saved?.event).toMatchObject({ title: "Fictional lab", revision: 2 });
    expect(db.writes).toEqual([
      {
        table: "planner_events",
        method: "update",
        filters: { "id.eq": event.id, "owner_id.eq": owner, "revision.eq": 1 },
      },
    ]);
  });

  it("returns the newer event instead of overwriting it", async () => {
    const event = db.add(owner, {});
    const opened = { ...event };
    Object.assign(event, { title: "Changed elsewhere", revision: 2 });
    const result = await edit(opened, { title: "Stale" });
    expect(result.success).toBeUndefined();
    expect(result.conflict?.event).toMatchObject({
      title: "Changed elsewhere",
      revision: 2,
    });
    expect(db.writes).toEqual([]);
    expect(titles()).toEqual(["Changed elsewhere"]);
  });

  it("notices a change that arrives between the check and the write", async () => {
    const event = db.add(owner, {});
    const opened = { ...event };
    db.beforeWrite = () => Object.assign(event, { title: "Quicker", revision: 2 });
    const result = await edit(opened, { title: "Slower" });
    expect(result.conflict?.event).toMatchObject({ title: "Quicker", revision: 2 });
    expect(titles()).toEqual(["Quicker"]);
  });

  it("treats another account's event like a missing one", async () => {
    const foreign = db.add(stranger, {});
    for (const result of [
      await edit(foreign, { title: "Taken" }),
      await remove(foreign),
      await edit({ ...foreign, id: randomUUID() }),
    ])
      expect(result).toEqual({
        message: "This event is no longer available. Nothing was saved.",
        conflict: { event: null, series: [] },
      });
    expect(db.rows).toEqual([foreign]);
  });

  it("scopes removals and reports stale ones", async () => {
    const event = db.add(owner, {});
    expect((await remove({ ...event, revision: 7 })).conflict?.event?.id).toBe(event.id);
    expect(await remove(event)).toEqual({ success: true, message: "Event removed." });
    expect(db.writes.at(-1)?.filters).toEqual({
      "id.eq": event.id,
      "owner_id.eq": owner,
      "revision.eq": 1,
    });
    expect((await remove(event)).conflict).toEqual({ event: null, series: [] });
  });

  it("rejects malformed targets before any request", async () => {
    const event = db.add(owner, {});
    const item = { id: event.id, revision: 1 };
    const malformed: Record<string, string>[] = [
      { id: "not-an-event" },
      { revision: "0" },
      { revision: "1.5" },
      { revision: "" },
      { operation: "archive" },
      { series_id: "x" },
      { scope: "later", seen: JSON.stringify([item]) },
      ...[
        "",
        "{}",
        "[]",
        "[1]",
        JSON.stringify([{ ...item, revision: "1" }]),
        JSON.stringify([{ ...item, id: "x" }]),
        JSON.stringify(Array(27).fill(item)),
      ].map((seen) => ({ series_id: randomUUID(), scope: "later", seen })),
    ];
    for (const values of malformed)
      for (const run of [edit, remove]) {
        const result = await run(event, values);
        expect(result.message).toContain("could not be saved");
      }
    expect(db.requests).toEqual([]);
  });

  it("reports another account's or a missing subject as unavailable", async () => {
    db.failWrite = "23503";
    expect(await create({ subject_id: subject })).toEqual({
      message: "That subject is unavailable. Choose another subject or leave it blank.",
    });
  });
});

describe("overlap warnings", () => {
  const at = (from: number, to: number) => ({
    starts_at: new Date(Date.UTC(2027, 0, 11, from)).toISOString(),
    ends_at: new Date(Date.UTC(2027, 0, 11, to)).toISOString(),
  });

  it("asks before saving a single event, and saves once it is confirmed", async () => {
    db.add(owner, { title: "Study group", ...at(2, 4) });
    const { overlaps, success } = await create();
    expect(success).toBeUndefined();
    expect(overlaps?.items).toMatchObject([{ title: "Study group" }]);
    expect(overlaps?.changed).toBe(false);
    expect(db.writes).toEqual([]);
    expect(revalidate).not.toHaveBeenCalled();
    const saved = await create({ confirm: overlaps?.confirm ?? "" });
    expect(saved.success).toBe(true);
    expect(own()).toHaveLength(2);
  });

  it("never shows, counts or hints at another account's events", async () => {
    db.add(stranger, { title: "Foreign secret", ...at(1, 3) });
    db.addSeries(stranger, 14);
    expect(await create()).toEqual({ success: true, message: "Event saved." });
    db.add(owner, { title: "Own", ...at(5, 7) });
    const event = own()[0];
    const { overlaps } = await edit(event, {
      starts_at: "2027-01-11T13:00",
      ends_at: "2027-01-11T15:00",
    });
    expect(overlaps?.items.map(({ title }) => title)).toEqual(["Own"]);
    // The database hides them too; every read also asks only for the owner's.
    const reads = db.requests.filter(({ method }) => method === "select");
    expect(reads.length).toBeGreaterThan(1);
    for (const { filters } of reads) expect(filters["owner_id.eq"]).toBe(owner);
  });

  it("asks again when an overlap that was folded away changed", async () => {
    const others = Array.from({ length: 8 }, (_, week) => {
      const time = (hour: number) =>
        new Date(Date.UTC(2027, 0, 11 + week * 7, hour)).toISOString();
      return db.add(owner, {
        title: `Study ${week + 1}`,
        starts_at: time(2),
        ends_at: time(4),
      });
    });
    const id = randomUUID();
    const first = await weekly("2027-03-01", { series_id: id });
    expect(first.overlaps?.items).toHaveLength(8);
    const confirm = first.overlaps?.confirm ?? "";
    others[7].ends_at = new Date(Date.UTC(2027, 2, 1, 5)).toISOString();
    const second = await weekly("2027-03-01", { series_id: id, confirm });
    expect(second.overlaps?.changed).toBe(true);
    expect(db.writes).toEqual([]);
    const third = await weekly("2027-03-01", {
      series_id: id,
      confirm: second.overlaps?.confirm ?? "",
    });
    expect(third).toEqual({ success: true, message: "8 events saved." });
  });

  it("does not ask when the time stays, or for the event's own old time", async () => {
    const event = db.add(owner, { ...at(1, 3) });
    db.add(owner, { title: "Beside it", ...at(2, 4) });
    expect((await edit(event, { title: "New title" })).success).toBe(true);
    expect(db.requests.map(({ method }) => method)).toEqual(["select", "update"]);
    const { overlaps } = await edit(event, { starts_at: "2027-01-11T09:30" });
    expect(overlaps?.items.map(({ title }) => title)).toEqual(["Beside it"]);
  });

  it("names both events when a series would overlap itself", async () => {
    const rows = db.addSeries(owner, 4);
    // The opened event was moved next to the following one.
    Object.assign(rows[1], {
      starts_at: "2027-01-25T04:00:00.000Z",
      ends_at: "2027-01-25T06:00:00.000Z",
    });
    const { overlaps } = await edit(rows[1], {
      ...later(rows.slice(1)),
      starts_at: "2027-01-25T10:00",
      ends_at: "2027-01-25T12:00",
    });
    expect(overlaps?.items).toHaveLength(1);
    expect(overlaps?.items[0].own).toBeDefined();
  });
});

describe("weekly events", () => {
  it("creates every event at the same local time in one write", async () => {
    expect(await weekly("2027-04-12", { title: "Fictional algebra" })).toEqual({
      success: true,
      message: "14 events saved.",
    });
    expect(starts()[0]).toBe("2027-01-11T09:00");
    expect(starts()[13]).toBe("2027-04-12T09:00");
    expect(db.writes).toHaveLength(1);
  });

  it("allows 26 events, and refuses 27 or 1 without a write", async () => {
    expect((await weekly("2027-07-11")).message).toBe("26 events saved.");
    expect((await weekly("2027-07-12")).message).toBe(
      "A series can have at most 26 events. The latest last date is Mon 5 Jul 2027.",
    );
    expect((await weekly("2027-01-17")).message).toContain("at least one week after");
    for (const date of ["", "2027-02-30", "soon"])
      expect((await weekly(date)).message).toBe("Enter a valid last date.");
    expect(db.writes).toHaveLength(1);
    expect(own()).toHaveLength(26);
  });

  it("recognizes a repeated submission, also one that raced the first", async () => {
    const series_id = randomUUID();
    const already = { success: true, message: "These events were already saved." };
    expect((await weekly("2027-03-01", { series_id })).message).toBe("8 events saved.");
    expect(await weekly("2027-03-01", { series_id })).toEqual(already);
    expect(own()).toHaveLength(8);
    const raced = randomUUID();
    const values = { starts_at: "2027-01-12T09:00", ends_at: "2027-01-12T11:00" };
    db.beforeWrite = () => db.addSeries(owner, 1, raced);
    expect(await weekly("2027-03-02", { ...values, series_id: raced })).toEqual(already);
    expect(own()).toHaveLength(9);
  });

  it("needs the same requests for 2 events as for 26", async () => {
    const methods = async (count: number) => {
      db = new PlannerDatabase();
      const last = new Date(Date.UTC(2027, 0, 11 + (count - 1) * 7));
      const steps: string[][] = [];
      const step = async (run: Promise<{ success?: boolean }>) => {
        expect((await run).success).toBe(true);
        steps.push(db.requests.splice(0).map(({ method }) => method));
      };
      await step(weekly(last.toISOString().slice(0, 10)));
      const rows = own();
      const time = { starts_at: "2027-01-11T14:00", ends_at: "2027-01-11T16:00" };
      await step(edit(rows[0], { ...later(rows), ...time }));
      await step(remove(own()[0], later(own())));
      return steps;
    };
    const two = await methods(2);
    expect(two).toEqual([
      ["select", "rpc"],
      ["select", "select", "rpc", "select"],
      ["select", "rpc"],
    ]);
    expect(await methods(26)).toEqual(two);
  });

  it("changes one event alone and leaves the others", async () => {
    const rows = db.addSeries(owner, 4);
    const before = copy();
    const result = await edit(rows[1], {
      starts_at: "2027-01-19T09:00",
      ends_at: "2027-01-19T11:00",
    });
    expect(result.message).toBe("Event saved.");
    expect(result.saved?.series).toHaveLength(4);
    const saved = result.saved?.series.find(({ id }) => id === rows[1].id);
    expect(saved?.revision).toBe(2);
    expect([db.rows[0], db.rows[2], db.rows[3]]).toEqual([
      before[0],
      before[2],
      before[3],
    ]);
    // Its regular slot stays, so the database marks it as moved.
    expect(db.rows[1].series_starts_at).toBe(before[1].series_starts_at);
  });

  it("gives later events only the fields that changed", async () => {
    const rows = db.addSeries(owner, 4);
    Object.assign(rows[2], { description: "Fictional quiz", title: "Own title" });
    const result = await edit(rows[1], {
      ...later(rows.slice(1)),
      subject_id: subject,
    });
    expect(result.message).toBe("3 events saved.");
    expect(db.rows.map((row) => row.subject_id)).toEqual([
      null,
      subject,
      subject,
      subject,
    ]);
    expect(db.rows[2]).toMatchObject({
      description: "Fictional quiz",
      title: "Own title",
    });
  });

  it("changes no time when a moved event gets only a new title", async () => {
    const rows = db.addSeries(owner, 4);
    rows[1].starts_at = "2027-01-20T01:00:00+00:00";
    rows[1].ends_at = "2027-01-20T03:00:00.123456+00:00";
    const before = copy();
    const values = { ...later(rows.slice(1)), title: "Room B2" };
    expect((await edit(rows[1], values)).message).toBe("3 events saved.");
    const times = ({ starts_at, ends_at, series_starts_at }: PlannerEvent) => [
      starts_at,
      ends_at,
      series_starts_at,
    ];
    expect(db.rows.map(times)).toEqual(before.map(times));
  });

  it("follows the original order across removed and out-of-order events", async () => {
    let rows = db.addSeries(owner, 14);
    const shift = (row: PlannerEvent, days: number) => {
      row.starts_at = new Date(Date.parse(row.starts_at) + days * 864e5).toISOString();
      row.ends_at = new Date(Date.parse(row.ends_at) + days * 864e5).toISOString();
    };
    shift(rows[3], 11);
    shift(rows[8], -31);
    db.rows = db.rows.filter((row) => ![2, 14].includes(row.series_index ?? 0));
    rows = [...db.rows];
    const affected = rows.filter((row) => (row.series_index ?? 0) >= 5);
    const result = await edit(affected[0], {
      ...later(affected),
      starts_at: "2027-02-08T10:00",
      ends_at: "2027-02-08T12:00",
    });
    expect(result.message).toBe("9 events saved.");
    expect(starts()).toEqual([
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
    const removed = await remove(affected[0], later(affected));
    expect(removed.message).toBe("9 events removed.");
    // The earlier event stays, although it now happens after the opened one.
    expect(starts()).toEqual([
      "2027-01-11T09:00",
      "2027-01-25T09:00",
      "2027-02-12T09:00",
    ]);
  });

  it.each([
    ["the opened event changed", () => db.rows[1].revision++],
    ["a later event changed", () => db.rows[3].revision++],
    ["a later event was removed", () => db.rows.splice(3, 1)],
    ["the final event was removed", () => db.rows.pop()],
    ["the opened event was removed", () => db.rows.splice(1, 1)],
  ])("saves and removes nothing when %s", async (_, change) => {
    const rows = db.addSeries(owner, 6).map((row) => ({ ...row }));
    change();
    const before = copy();
    const values = { ...later(rows.slice(1)), title: "Stale" };
    for (const result of [await edit(rows[1], values), await remove(rows[1], values)]) {
      expect(result.success).toBeUndefined();
      const stored = before.some((row) => row.id === rows[1].id);
      expect(result.conflict?.series).toHaveLength(stored ? before.length : 0);
    }
    expect(db.rows).toEqual(before);
    expect(db.writes).toEqual([]);
  });

  it("returns the current series when a change wins the race", async () => {
    for (const run of [edit, remove]) {
      const rows = db.addSeries(owner, 3).map((row) => ({ ...row }));
      db.beforeWrite = () => {
        const last = db.rows.at(-1);
        if (last) last.revision = 5;
      };
      const result = await run(rows[0], { ...later(rows), title: "Late" });
      expect(result.conflict?.series.map(({ revision }) => revision)).toEqual(
        expect.arrayContaining([1, 1, 5]),
      );
      expect(titles()).not.toContain("Late");
    }
  });

  it("ignores changes to earlier events, which are not affected", async () => {
    const rows = db.addSeries(owner, 4);
    rows[0].revision = 9;
    const values = { ...later(rows.slice(1)), title: "Later" };
    expect((await edit(rows[1], values)).message).toBe("3 events saved.");
  });
});
