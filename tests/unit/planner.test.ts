import { describe, expect, it } from "vitest";
import {
  eventFields,
  eventInput,
  joinEventTimes,
  localDayStart,
  mondayOf,
  placeWeek,
  plannerWeek,
  resolveLocalMinute,
  weekDays,
  type PlannerDeadline,
  type PlannerEvent,
  shownDay,
} from "@/lib/planner";

const hours = (start: number, end: number) => (end - start) / 3600000;

describe("week selection", () => {
  const now = new Date("2026-12-16T03:00:00Z"); // Wednesday in Kuala Lumpur

  it("defaults to the current local week", () => {
    expect(plannerWeek(undefined, "Asia/Kuala_Lumpur", now)).toEqual({
      monday: "2026-12-14",
      current: "2026-12-14",
      rejected: false,
    });
  });

  it("uses the local date, not the UTC date, to find the current week", () => {
    // Sunday 23:30 UTC is already Monday in Kuala Lumpur.
    const sunday = new Date("2026-12-20T23:30:00Z");
    expect(plannerWeek(undefined, "Asia/Kuala_Lumpur", sunday).monday).toBe("2026-12-21");
    expect(plannerWeek(undefined, "UTC", sunday).monday).toBe("2026-12-14");
  });

  it("normalizes valid dates to their Monday within the supported years", () => {
    expect(plannerWeek("2026-12-20", "UTC", now).monday).toBe("2026-12-14");
    expect(plannerWeek("2000-01-03", "UTC", now)).toMatchObject({
      monday: "2000-01-03",
      rejected: false,
    });
    expect(plannerWeek("2100-12-31", "UTC", now)).toMatchObject({
      monday: "2100-12-27",
      rejected: false,
    });
  });

  it("rejects malformed, impossible and out-of-range weeks", () => {
    for (const value of [
      "2026-02-30",
      "2026-12-1",
      "next",
      "1999-12-31",
      "2000-01-02",
      "2101-01-03",
      "20261214",
    ])
      expect(plannerWeek(value, "UTC", now)).toEqual({
        monday: "2026-12-14",
        current: "2026-12-14",
        rejected: true,
      });
  });

  it("finds Mondays across month and year boundaries", () => {
    expect(mondayOf("2027-01-01")).toBe("2026-12-28");
    expect(mondayOf("2026-03-01")).toBe("2026-02-23");
  });
});

describe("local day and week boundaries", () => {
  it("resolves fixed-offset weeks to 168 hours", () => {
    const days = weekDays("2026-12-14", "Asia/Kuala_Lumpur");
    expect(new Date(days[0].start).toISOString()).toBe("2026-12-13T16:00:00.000Z");
    expect(hours(days[0].start, days[6].end)).toBe(168);
  });

  it("resolves daylight-saving weeks to 167 and 169 hours", () => {
    const spring = weekDays("2026-03-02", "America/New_York");
    const autumn = weekDays("2026-10-26", "America/New_York");
    expect(hours(spring[0].start, spring[6].end)).toBe(167);
    expect(hours(autumn[0].start, autumn[6].end)).toBe(169);
    expect(hours(spring[6].start, spring[6].end)).toBe(23);
    expect(hours(autumn[6].start, autumn[6].end)).toBe(25);
  });

  it("starts a day at the transition when local midnight is skipped", () => {
    // Havana skips from 23:59 on March 7 to 01:00 on March 8, 2026.
    const start = localDayStart("2026-03-08", "America/Havana");
    expect(new Date(start).toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(hours(localDayStart("2026-03-07", "America/Havana"), start)).toBe(24);
  });

  it("uses the earlier occurrence when local midnight repeats", () => {
    // Havana repeats 00:00 to 00:59 on November 1, 2026.
    const start = localDayStart("2026-11-01", "America/Havana");
    expect(new Date(start).toISOString()).toBe("2026-11-01T04:00:00.000Z");
    expect(hours(start, localDayStart("2026-11-02", "America/Havana"))).toBe(25);
  });

  it("keeps consecutive days contiguous and half-open", () => {
    const days = weekDays("2026-03-02", "America/Havana");
    for (let index = 1; index < 7; index++)
      expect(days[index].start).toBe(days[index - 1].end);
  });
});

describe("local time resolution", () => {
  it("converts local minutes to UTC instants", () => {
    expect(resolveLocalMinute("2026-12-17T17:30", "Asia/Kuala_Lumpur")).toEqual({
      instant: Date.parse("2026-12-17T09:30:00Z"),
    });
  });

  it("identifies skipped, repeated and malformed local times", () => {
    expect(resolveLocalMinute("2026-03-08T02:30", "America/New_York")).toEqual({
      problem: "nonexistent",
    });
    expect(resolveLocalMinute("2026-11-01T01:30", "America/New_York")).toEqual({
      problem: "ambiguous",
    });
    expect(resolveLocalMinute("2026-02-30T09:00", "UTC")).toEqual({ problem: "format" });
    expect(resolveLocalMinute("", "UTC")).toEqual({ problem: "format" });
  });
});

describe("event validation", () => {
  const form = (overrides: Record<string, string> = {}) => {
    const data = new FormData();
    for (const [name, value] of Object.entries({
      title: "  Fictional lecture ",
      kind: "class",
      description: "",
      subject_id: "",
      starts_at: "2026-12-14T09:00",
      ends_at: "2026-12-14T11:00",
      ...overrides,
    }))
      data.set(name, value);
    return data;
  };

  it("returns only editable fields with UTC instants", () => {
    const owner = form({ owner_id: "someone-else", revision: "99" });
    expect(eventInput(owner, "Asia/Kuala_Lumpur")).toEqual({
      values: {
        kind: "class",
        title: "Fictional lecture",
        description: null,
        subject_id: null,
        starts_at: "2026-12-14T01:00:00.000Z",
        ends_at: "2026-12-14T03:00:00.000Z",
      },
    });
  });

  it("accepts exactly 168 hours across a daylight-saving change", () => {
    const result = eventInput(
      form({ starts_at: "2026-03-07T12:00", ends_at: "2026-03-14T13:00" }),
      "America/New_York",
    );
    expect(
      "values" in result &&
        hours(Date.parse(result.values.starts_at), Date.parse(result.values.ends_at)),
    ).toBe(168);
  });

  it.each([
    [{ title: "   " }, "Enter a title of 1 to 200 characters."],
    [{ title: "x".repeat(201) }, "Enter a title of 1 to 200 characters."],
    [{ kind: "exam" }, "Choose class, study or other."],
    [
      { description: "x".repeat(4001) },
      "Keep the description to 4000 characters or fewer.",
    ],
    [{ subject_id: "not-a-subject" }, "Choose an available subject."],
    [{ starts_at: "" }, "Enter a valid start date and time."],
    [{ ends_at: "2026-02-30T09:00" }, "Enter a valid end date and time."],
    [{ ends_at: "2026-12-14T09:00" }, "The end must be after the start."],
    [{ ends_at: "2026-12-14T08:00" }, "The end must be after the start."],
    [{ ends_at: "2026-12-21T09:01" }, "An event can last at most 7 days (168 hours)."],
  ])("rejects %o", (overrides, error) => {
    expect(eventInput(form(overrides), "Asia/Kuala_Lumpur")).toEqual({ error });
  });

  it("explains skipped and repeated local times", () => {
    const skipped = eventInput(
      form({ starts_at: "2026-03-08T02:30", ends_at: "2026-03-08T04:00" }),
      "America/New_York",
    );
    expect(skipped).toEqual({
      error:
        "The start time 2026-03-08 02:30 does not exist in America/New_York because of a daylight-saving change. Choose another time.",
    });
    const repeated = eventInput(
      form({ starts_at: "2026-11-01T00:30", ends_at: "2026-11-01T01:30" }),
      "America/New_York",
    );
    expect(repeated).toEqual({
      error:
        "The end time 2026-11-01 01:30 occurs twice in America/New_York because of a daylight-saving change. Choose another time.",
    });
  });
});

describe("the event form's date and times", () => {
  const fields = (values: Record<string, string>) => {
    const data = new FormData();
    for (const [name, value] of Object.entries(values)) data.set(name, value);
    return data;
  };
  const sameDay = {
    title: "Fictional lecture",
    kind: "class",
    start_date: "2026-12-28",
    start_time: "09:00",
    end_time: "11:00",
  };

  it("ends a same-day event on its start date", () => {
    // A leftover end date does not count while the event is on one day.
    const data = fields({ ...sameDay, end_date: "2026-12-30" });
    expect(joinEventTimes(data)).toEqual({ startDate: "2026-12-28", spansDays: false });
    expect(Object.fromEntries(data)).toEqual({
      title: "Fictional lecture",
      kind: "class",
      starts_at: "2026-12-28T09:00",
      ends_at: "2026-12-28T11:00",
    });
  });

  it("uses the end date only when the event ends on another day", () => {
    const data = fields({ ...sameDay, other_day: "on", end_date: "2026-12-30" });
    expect(joinEventTimes(data).spansDays).toBe(true);
    expect(data.get("ends_at")).toBe("2026-12-30T11:00");
  });

  it("leaves missing parts for the server to refuse", () => {
    const data = fields({ title: "Fictional lecture", kind: "class", other_day: "on" });
    joinEventTimes(data);
    expect(eventInput(data, "Asia/Kuala_Lumpur")).toEqual({
      error: "Enter a valid start date and time.",
    });
  });

  it("gives back exactly the same instants for an unchanged event", () => {
    for (const [zone, start, end] of [
      ["Asia/Kuala_Lumpur", "2026-12-28T01:00:00.000Z", "2026-12-28T03:00:00.000Z"],
      ["Asia/Kuala_Lumpur", "2026-12-28T14:00:00.000Z", "2026-12-28T18:00:00.000Z"],
      // Exactly 168 hours, across the end of daylight saving.
      ["America/New_York", "2026-10-29T16:00:00.000Z", "2026-11-05T16:00:00.000Z"],
    ]) {
      const saved = eventFields(start, end, zone);
      const data = fields({
        title: "Fictional event",
        kind: "other",
        start_date: saved.startDate,
        start_time: saved.startTime,
        end_date: saved.endDate,
        end_time: saved.endTime,
        ...(saved.spansDays ? { other_day: "on" } : {}),
      });
      joinEventTimes(data);
      expect(eventInput(data, zone)).toMatchObject({
        values: { starts_at: start, ends_at: end },
      });
    }
  });
});

describe("week placement", () => {
  const timezone = "Asia/Kuala_Lumpur";
  const days = weekDays("2026-12-14", timezone);
  const event = (
    id: string,
    title: string,
    start: string,
    end: string,
  ): PlannerEvent => ({
    id,
    kind: "class",
    title,
    description: null,
    subject_id: null,
    starts_at: start,
    ends_at: end,
    revision: 1,
    series_id: null,
    series_index: null,
    series_starts_at: null,
    series_ends_at: null,
  });
  const deadline = (
    id: string,
    title: string,
    due: string,
    status = "pending",
  ): PlannerDeadline => ({
    id,
    title,
    status,
    due_at: due,
    subject_id: null,
  });
  // Local midnight Monday 14 December is 2026-12-13T16:00Z.
  const placed = placeWeek(
    days,
    [
      event("a", "Overlap one", "2026-12-14T01:00:00Z", "2026-12-14T03:00:00Z"),
      event("b", "Overlap two", "2026-12-14T02:00:00Z", "2026-12-14T04:00:00Z"),
      event("c", "Overnight", "2026-12-15T14:00:00Z", "2026-12-16T02:00:00Z"),
      event("d", "Ends at midnight", "2026-12-16T14:00:00Z", "2026-12-16T16:00:00Z"),
      event("e", "Three days", "2026-12-18T10:00:00Z", "2026-12-20T20:00:00Z"),
    ],
    [
      deadline("t1", "At Monday midnight", "2026-12-13T16:00:00Z"),
      deadline("t2", "Completed essay", "2026-12-14T02:00:00Z", "completed"),
      deadline("t3", "At next Monday midnight", "2026-12-20T16:00:00Z"),
    ],
  );
  const titles = (index: number) =>
    placed[index].items.map((item) =>
      item.type === "event" ? item.event.title : item.task.title,
    );

  it("orders overlapping events and deadlines by time", () => {
    expect(titles(0)).toEqual([
      "At Monday midnight",
      "Overlap one",
      "Overlap two",
      "Completed essay",
    ]);
  });

  it("places multi-day events on each overlapped day with continuation flags", () => {
    expect(titles(1)).toEqual(["Overnight"]);
    expect(titles(2)).toEqual(["Overnight", "Ends at midnight"]);
    const overnight = placed[2].items[0];
    expect(
      overnight.type === "event" && [overnight.startsBefore, overnight.endsAfter],
    ).toEqual([true, false]);
    expect(titles(3)).toEqual([]);
    expect(titles(4)).toEqual(["Three days"]);
    expect(titles(5)).toEqual(["Three days"]);
    expect(titles(6)).toEqual(["Three days"]);
    const middle = placed[5].items[0];
    expect(middle.type === "event" && [middle.startsBefore, middle.endsAfter]).toEqual([
      true,
      true,
    ]);
  });

  it("uses half-open day bounds for deadlines and events", () => {
    // An event ending exactly at local midnight does not appear on the next day.
    expect(titles(3)).not.toContain("Ends at midnight");
    // A deadline at the end of the week belongs to the following week.
    expect(placed.flatMap((_, index) => titles(index))).not.toContain(
      "At next Monday midnight",
    );
  });
});

it("always has a day to show on phones", () => {
  const week = ["2026-12-14", "2026-12-15", "2026-12-20"];
  expect(shownDay(week, null, "2026-12-15")).toBe("2026-12-15");
  expect(shownDay(week, "2026-12-20", "2026-12-15")).toBe("2026-12-20");
  // Another week has no today, so it starts at its first day.
  expect(shownDay(week, null, "2026-12-30")).toBe("2026-12-14");
  // A page left open past Sunday refreshes into a week without the chosen day.
  const next = ["2026-12-21", "2026-12-22"];
  expect(shownDay(next, "2026-12-20", "2026-12-21")).toBe("2026-12-21");
});
