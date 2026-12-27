import { describe, expect, it } from "vitest";
import { overlapConfirmation } from "@/lib/planner-confirmation";
import {
  changedSince,
  findOverlaps,
  isException,
  moveSeries,
  newSeries,
  rebase,
  selectLater,
  seriesProblem,
  seriesRow,
  seriesSummary,
  shownOverlaps,
  whenOf,
  type SeriesRow,
} from "@/lib/planner-series";
import { localMinute } from "@/lib/tasks";

const KL = "Asia/Kuala_Lumpur";
const LON = "Europe/London";
const NY = "America/New_York";
const day = 86400000;
const hour = 3600000;

const when = (
  startDate: string,
  startTime = "09:00",
  endTime = "11:00",
  endDate = startDate,
) => ({ startDate, startTime, endDate, endTime });
const local = (at: number, zone: string) => localMinute(new Date(at), zone);
const starts = (rows: { start: number }[], zone = KL) =>
  rows.map(({ start }) => local(start, zone));

/** A saved series of `count` weekly events, e1, e2 and so on. */
function series(count = 6, zone = KL, first = when("2027-01-04")): SeriesRow[] {
  const last = new Date(Date.parse(first.startDate) + (count - 1) * 7 * day);
  const planned = newSeries(first, last.toISOString().slice(0, 10), zone);
  if ("error" in planned) throw new Error(planned.error);
  return planned.slots.map(({ start, end }, position) => ({
    id: `e${position + 1}`,
    index: position + 1,
    revision: 1,
    start,
    end,
    slotStart: start,
    slotEnd: end,
  }));
}
/** The events after moving one of them alone by whole days. */
const move = (rows: SeriesRow[], id: string, days: number) =>
  rows.map((row) =>
    row.id === id
      ? { ...row, start: row.start + days * day, end: row.end + days * day }
      : row,
  );
const without = (rows: SeriesRow[], ...ids: string[]) =>
  rows.filter(({ id }) => !ids.includes(id));
function moved(rows: SeriesRow[], id: string, to: ReturnType<typeof when>, zone = KL) {
  const result = moveSeries(rows, id, to, zone);
  if ("error" in result) throw new Error(result.error);
  return result;
}
const later = (rows: SeriesRow[], id: string) => {
  const selection = selectLater(rows, id);
  if (!selection) throw new Error("missing");
  return selection;
};
const ids = (rows: { id: string }[]) => rows.map(({ id }) => id);

describe("dates of a new series", () => {
  const count = (first: string, last: string) => {
    const planned = newSeries(when(first), last, KL);
    return "error" in planned ? planned : planned.slots.length;
  };

  it("includes the last date when an event falls on it, and stops before it otherwise", () => {
    expect(count("2027-01-04", "2027-04-05")).toBe(14);
    expect(count("2027-01-04", "2027-04-04")).toBe(13);
  });

  it("fits 26 and refuses 27 with the latest date that fits", () => {
    expect(count("2027-01-04", "2027-06-28")).toBe(26);
    expect(count("2027-01-04", "2027-07-04")).toBe(26);
    expect(count("2027-01-04", "2027-07-05")).toEqual({
      error: "too many",
      latest: "2027-06-28",
    });
  });

  it("refuses one event or a last date before the first", () => {
    for (const last of ["2027-01-10", "2027-01-01"])
      expect(count("2027-01-04", last)).toEqual({ error: "too few" });
  });

  it.each([
    [LON, "2027-03-01"],
    [NY, "2027-02-15"],
    [LON, "2027-10-04"],
  ])("keeps the local time across daylight saving (%s, from %s)", (zone, first) => {
    const rows = series(8, zone, when(first));
    expect(starts(rows, zone).every((start) => start.endsWith("09:00"))).toBe(true);
    const utc = rows.map(({ start }) => new Date(start).toISOString().slice(11));
    expect(new Set(utc).size).toBe(2);
  });

  it("refuses a skipped or repeated local time and names the date", () => {
    const night = (first: string, last: string) =>
      newSeries(when(first, "01:30", "03:00"), last, LON);
    const skipped = night("2027-03-14", "2027-04-11");
    expect(skipped).toEqual({ error: "nonexistent", date: "2027-03-28" });
    expect(night("2027-10-17", "2027-11-14")).toEqual({
      error: "ambiguous",
      date: "2027-10-31",
    });
    expect("error" in skipped && seriesProblem(skipped, LON)).toBe(
      "On Sun 28 Mar 2027, this time does not exist in Europe/London because of a daylight-saving change. Choose another time.",
    );
  });
});

describe("moving this and later ones", () => {
  it("moves later regular events and leaves earlier ones out", () => {
    const { rows } = moved(series(), "e3", when("2027-01-19", "14:00", "15:00"));
    expect(ids(rows)).toEqual(["e3", "e4", "e5", "e6"]);
    expect(starts(rows)).toEqual([
      "2027-01-19T14:00",
      "2027-01-26T14:00",
      "2027-02-02T14:00",
      "2027-02-09T14:00",
    ]);
    expect(rows.some(isException)).toBe(false);
  });

  it("keeps the time of a later event that was moved alone, still as an exception", () => {
    const { rows, kept } = moved(move(series(), "e5", 2), "e3", when("2027-01-19"));
    expect(kept).toBe(1);
    expect(starts(rows)).toEqual([
      "2027-01-19T09:00",
      "2027-01-26T09:00",
      "2027-02-03T09:00",
      "2027-02-09T09:00",
    ]);
    expect(local(rows[2].slotStart, KL)).toBe("2027-02-02T09:00");
    expect(rows.map(isException)).toEqual([false, false, true, false]);
  });

  it("makes a kept event regular when it already sits on the new slot", () => {
    const { rows } = moved(move(series(), "e5", 1), "e3", when("2027-01-19"));
    expect(rows.some(isException)).toBe(false);
  });

  it("follows the entered weekday when the opened event was moved within its week", () => {
    const rows = move(series(), "e3", 2);
    const result = moved(rows, "e3", when("2027-01-20", "13:00", "15:00")).rows;
    expect(starts(result)).toEqual([
      "2027-01-20T13:00",
      "2027-01-27T13:00",
      "2027-02-03T13:00",
      "2027-02-10T13:00",
    ]);
    expect(result.some(isException)).toBe(false);
  });

  it("keeps later events in their own weeks when the opened one was moved to another", () => {
    const rows = move(series(), "e3", 12);
    const result = moved(rows, "e3", when("2027-01-30", "13:00", "15:00")).rows;
    expect(starts(result)).toEqual([
      "2027-01-30T13:00",
      "2027-01-30T13:00",
      "2027-02-06T13:00",
      "2027-02-13T13:00",
    ]);
    expect(local(result[0].slotStart, KL)).toBe("2027-01-23T13:00");
    expect(result.map(isException)).toEqual([true, false, false, false]);
    const proposed = result.map((row) => ({ ...row, key: row.id, moved: true }));
    expect(findOverlaps(proposed, [])).toEqual([["e3", "e4"]]);
  });

  it("moves the rest one week later with a regular event, as for a semester break", () =>
    expect(starts(moved(series(), "e4", when("2027-02-01")).rows)).toEqual([
      "2027-02-01T09:00",
      "2027-02-08T09:00",
      "2027-02-15T09:00",
    ]));

  it("keeps that break after a later change of time from an earlier event", () => {
    const rows = series();
    const broken = [...rows.slice(0, 3), ...moved(rows, "e4", when("2027-02-01")).rows];
    expect(
      starts(moved(broken, "e2", when("2027-01-11", "10:00", "12:00")).rows),
    ).toEqual([
      "2027-01-11T10:00",
      "2027-01-18T10:00",
      "2027-02-01T10:00",
      "2027-02-08T10:00",
      "2027-02-15T10:00",
    ]);
  });

  it("moves later Mondays to the Sundays before them", () =>
    expect(starts(moved(series(3), "e2", when("2027-01-10")).rows)).toEqual([
      "2027-01-10T09:00",
      "2027-01-17T09:00",
    ]));

  it("keeps the new local hour across daylight saving", () => {
    const rows = series(8, LON, when("2027-03-01"));
    const result = moved(rows, "e2", when("2027-03-09", "10:00", "12:00"), LON).rows;
    expect(starts(result, LON).every((start) => start.endsWith("10:00"))).toBe(true);
  });

  it("keeps the length of an overnight event", () => {
    const night = when("2027-01-04", "22:00", "02:00", "2027-01-05");
    const to = when("2027-01-12", "23:00", "03:00", "2027-01-13");
    const { rows } = moved(series(4, KL, night), "e2", to);
    expect(rows.every(({ start, end }) => end - start === 4 * hour)).toBe(true);
  });

  it("refuses everything when one event would land in a skipped hour", () =>
    expect(
      moveSeries(
        series(8, LON, when("2027-03-07")),
        "e2",
        when("2027-03-14", "01:30", "03:00"),
        LON,
      ),
    ).toEqual({ error: "nonexistent", date: "2027-03-28" }));
});

describe("overlaps", () => {
  const event = (key: string, start: number, end: number, isMoved = true) => ({
    key,
    start,
    end,
    moved: isMoved,
  });

  it("starts at one shared minute, not at back-to-back times", () => {
    const proposed = [event("n", 10, 20)];
    const saved = (...list: [string, number, number][]) =>
      list.map(([key, start, end]) => ({ key, start, end }));
    expect(findOverlaps(proposed, saved(["a", 0, 10], ["b", 20, 30]))).toEqual([]);
    expect(
      findOverlaps(proposed, saved(["a", 0, 11], ["c", 5, 40], ["d", 12, 13])),
    ).toHaveLength(3);
  });

  it("uses the same rule for a single event", () =>
    expect(findOverlaps([event("new", 10, 20)], [event("a", 15, 16)])).toEqual([
      ["new", "a"],
    ]));

  it("never compares an edited event with its own old time", () =>
    expect(
      findOverlaps([event("a", 12, 22)], [event("a", 10, 20), event("b", 30, 40)]),
    ).toEqual([]));

  it("ignores an old time being given up, also for another edited event", () =>
    expect(
      findOverlaps(
        [event("a", 100, 110), event("b", 10, 20)],
        [event("a", 10, 20), event("b", 200, 210)],
      ),
    ).toEqual([]));

  it("finds overlaps between two events of the same save", () =>
    expect(findOverlaps([event("a", 10, 20), event("b", 15, 25, false)], [])).toEqual([
      ["a", "b"],
    ]));

  it("does not report an old overlap between events that stay in place", () =>
    expect(
      findOverlaps(
        [event("a", 10, 20, false), event("b", 15, 25, false), event("c", 90, 95)],
        [event("d", 12, 13)],
      ),
    ).toEqual([]));

  it("confirms only the same times and the same overlaps", () => {
    const proposed = [event("a", 10, 20), event("b", 30, 40)];
    const saved = [event("x", 15, 16), event("y", 50, 60)];
    const confirm = (p: typeof proposed, s: typeof saved) =>
      overlapConfirmation(p, s, findOverlaps(p, s));
    const first = confirm(proposed, saved);
    expect(confirm([...proposed].reverse(), [...saved].reverse())).toBe(first);
    expect(confirm(proposed, [...saved, event("far", 900, 910)])).toBe(first);
    for (const other of [
      confirm([event("a", 11, 20), proposed[1]], saved),
      // An event that overlaps nothing also counts: its time was reviewed.
      confirm([proposed[0], event("b", 41, 45)], saved),
      confirm(proposed, [event("x", 15, 17), saved[1]]),
      confirm(proposed, [...saved, event("z", 35, 36)]),
      confirm(proposed, [saved[1]]),
    ])
      expect(other).not.toBe(first);
  });
});

describe("series with removed and moved events", () => {
  const first = when("2027-01-11");
  const weekly = () => series(14, KL, first);
  // 2 and 14 removed, 4 moved after 5, and 9 moved before 5.
  const example = () => move(move(without(weekly(), "e2", "e14"), "e4", 11), "e9", -31);

  it("counts less after a middle event is removed and keeps the dates", () =>
    expect(seriesSummary(without(weekly(), "e7"), KL)).toEqual({
      count: 13,
      first: "2027-01-11",
      last: "2027-04-12",
    }));

  it("ends earlier after the final event is removed", () =>
    expect(seriesSummary(without(weekly(), "e14"), KL)).toEqual({
      count: 13,
      first: "2027-01-11",
      last: "2027-04-05",
    }));

  it("starts later after the first event is removed", () =>
    expect(seriesSummary(without(weekly(), "e1"), KL).first).toBe("2027-01-18"));

  it("ends later when a middle event is moved past the end", () =>
    expect(seriesSummary(move(weekly(), "e6", 63), KL).last).toBe("2027-04-19"));

  it("ends with the latest event when the final one was moved earlier", () =>
    expect(seriesSummary(move(weekly(), "e14", -40), KL).last).toBe("2027-04-05"));

  it("renumbers nothing after a removal", () =>
    expect(
      later(without(weekly(), "e6", "e7"), "e5").affected.map(({ index }) => index),
    ).toEqual([5, 8, 9, 10, 11, 12, 13, 14]));

  it("has no later ones for the final event, whichever it is now", () => {
    expect(later(weekly(), "e14").affected).toHaveLength(1);
    expect(later(without(weekly(), "e14"), "e13").affected).toHaveLength(1);
  });

  it("selects by the original order when events were moved across the opened one", () => {
    const selection = later(example(), "e5");
    expect(ids(selection.affected)).toEqual([
      "e5",
      "e6",
      "e7",
      "e8",
      "e9",
      "e10",
      "e11",
      "e12",
      "e13",
    ]);
    expect(ids(selection.movedBefore)).toEqual(["e9"]);
    expect(ids(selection.movedAfter)).toEqual(["e4"]);
    expect(ids(selection.affected.filter(isException))).toEqual(["e9"]);
  });

  it("uses the original place of an opened event that was moved out of order", () => {
    expect(ids(later(example(), "e9").affected)).toEqual([
      "e9",
      "e10",
      "e11",
      "e12",
      "e13",
    ]);
    expect(later(example(), "e4").affected).toHaveLength(10);
  });

  it("gives the numbers of the approved example", () => {
    const rows = example();
    expect(seriesSummary(rows, KL)).toEqual({
      count: 12,
      first: "2027-01-11",
      last: "2027-04-05",
    });
    const time = (list: SeriesRow[], id: string) =>
      starts(list.filter((row) => row.id === id))[0];
    expect(time(rows, "e4")).toBe("2027-02-12T09:00");
    expect(time(rows, "e9")).toBe("2027-02-05T09:00");
    const result = moved(rows, "e5", when("2027-02-08", "10:00", "12:00"));
    expect([result.rows.length, result.kept]).toEqual([9, 1]);
    expect(starts(result.rows.filter((row) => !isException(row)))).toEqual(
      [
        "2027-02-08",
        "2027-02-15",
        "2027-02-22",
        "2027-03-01",
        "2027-03-15",
        "2027-03-22",
        "2027-03-29",
        "2027-04-05",
      ].map((date) => `${date}T10:00`),
    );
    expect(time(result.rows, "e9")).toBe("2027-02-05T09:00");
    const kept = result.rows.find(({ id }) => id === "e9");
    expect(kept && local(kept.slotStart, KL)).toBe("2027-03-08T10:00");
  });
});

describe("conflicts", () => {
  it("notices events changed, removed or added elsewhere", () => {
    const seen = series(14).map(({ id, revision }) => ({ id, revision }));
    expect(changedSince(seen, seen)).toEqual({ changed: [], removed: [], added: [] });
    expect(
      changedSince(seen, [
        { id: "e1", revision: 2 },
        ...seen.slice(1, 13),
        { id: "n", revision: 1 },
      ]),
    ).toEqual({ changed: ["e1"], removed: ["e14"], added: ["n"] });
  });

  it("keeps what the student typed and takes the rest from the stored event", () => {
    const opened = { title: "Lecture", when: "9-11", subject: "" };
    expect(
      rebase(opened, { ...opened, title: "Lecture B2" }, { ...opened, when: "13-15" }),
    ).toEqual({
      values: { title: "Lecture B2", when: "13-15", subject: "" },
      kept: ["title"],
      updated: ["when"],
      replaces: [],
      alreadySaved: false,
    });
  });

  it("keeps the typed value of a field changed on both sides and reports it", () => {
    const opened = { title: "Lecture", when: "9-11" };
    const result = rebase(
      opened,
      { ...opened, title: "Mine" },
      { ...opened, title: "Theirs" },
    );
    expect(result.values.title).toBe("Mine");
    expect(result.replaces).toEqual(["title"]);
  });

  it("recognizes a repeated save after a lost response", () =>
    expect(
      rebase({ title: "Lecture" }, { title: "New" }, { title: "New" }).alreadySaved,
    ).toBe(true));
});

describe("the complete set of overlaps", () => {
  const proposed = series(8).map(({ id, start, end }) => ({
    key: id,
    start,
    end,
    moved: true,
  }));
  const saved = proposed.map(({ start, end }, position) => ({
    key: `x${position + 1}`,
    start: start + hour,
    end: end + hour,
  }));

  it("shows five of eight and still counts all eight", () => {
    const all = findOverlaps(proposed, saved);
    expect(all).toHaveLength(8);
    expect(all.slice(0, shownOverlaps)).toHaveLength(5);
  });

  it("needs a new confirmation when an overlap that is not shown changes", () => {
    const confirm = (list: typeof saved) =>
      overlapConfirmation(proposed, list, findOverlaps(proposed, list));
    const first = confirm(saved);
    expect(confirm([...saved].reverse())).toBe(first);
    for (const list of [
      saved.slice(0, 7),
      saved.map((other) =>
        other.key === "x8" ? { ...other, end: other.end + hour } : other,
      ),
      [...saved, { ...saved[7], key: "x9" }],
    ])
      expect(confirm(list)).not.toBe(first);
  });
});

it("reads stored events and gives back the times a form shows", () => {
  const row = seriesRow({
    id: "e3",
    series_id: "s",
    series_index: 3,
    starts_at: "2027-01-19T01:00:00+00:00",
    ends_at: "2027-01-19T03:00:00+00:00",
    series_starts_at: "2027-01-18T01:00:00+00:00",
    series_ends_at: "2027-01-18T03:00:00+00:00",
    revision: 4,
  });
  expect([row.index, row.revision, isException(row)]).toEqual([3, 4, true]);
  expect(whenOf(row, KL)).toEqual(when("2027-01-19"));
});
