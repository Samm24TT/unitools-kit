import { describe, expect, it } from "vitest";
import {
  addDays,
  eventTimeLabel,
  localDayStart,
  placeWeek,
  type PlannerEvent,
} from "@/lib/planner";
import { nextScheduleChange, todaySchedule, type ScheduledEvent } from "@/lib/schedule";

const minute = 60000;
let count = 0;
function event(
  title: string,
  starts_at: string,
  ends_at: string,
  kind = "class",
): PlannerEvent {
  count += 1;
  return {
    id: `00000000-0000-4000-8000-${String(count).padStart(12, "0")}`,
    kind,
    title,
    description: null,
    subject_id: null,
    starts_at: new Date(starts_at).toISOString(),
    ends_at: new Date(ends_at).toISOString(),
    revision: 1,
    series_id: null,
    series_index: null,
    series_starts_at: null,
    series_ends_at: null,
  };
}
/** Places events on one local day, as the dashboard's loader does. */
function on(date: string, timeZone: string, events: PlannerEvent[]) {
  const start = localDayStart(date, timeZone);
  const end = localDayStart(addDays(date, 1), timeZone);
  const [day] = placeWeek([{ date, start, end }], events, []);
  return {
    start,
    end,
    items: day.items.filter((item): item is ScheduledEvent => item.type === "event"),
  };
}
const names = (items: ScheduledEvent[]) => items.map((item) => item.event.title);
function groups(items: ScheduledEvent[], now: string | number) {
  const result = todaySchedule(items, typeof now === "string" ? Date.parse(now) : now);
  return {
    ongoing: names(result.ongoing),
    next: result.next?.event.title ?? null,
    later: names(result.later),
    finished: names(result.finished),
  };
}

describe("today's schedule", () => {
  const { items } = on("2026-12-28", "Asia/Kuala_Lumpur", [
    event("Lab", "2026-12-28T14:00+08:00", "2026-12-28T16:00+08:00"),
    event("Lecture", "2026-12-28T09:00+08:00", "2026-12-28T11:00+08:00"),
    event("Study group", "2026-12-28T12:00+08:00", "2026-12-28T13:00+08:00", "study"),
    event("Badminton", "2026-12-28T20:00+08:00", "2026-12-28T21:00+08:00", "other"),
  ]);

  it("puts each event in exactly one group and changes at exact boundaries", () => {
    const at = Date.parse("2026-12-28T09:00+08:00");
    expect(groups(items, at - minute)).toEqual({
      ongoing: [],
      next: "Lecture",
      later: ["Study group", "Lab", "Badminton"],
      finished: [],
    });
    for (const now of [at, at + minute, at + 120 * minute - 1])
      expect(groups(items, now), String(now)).toEqual({
        ongoing: ["Lecture"],
        next: "Lab",
        later: ["Study group", "Badminton"],
        finished: [],
      });
    expect(groups(items, at + 120 * minute)).toEqual({
      ongoing: [],
      next: "Lab",
      later: ["Study group", "Badminton"],
      finished: ["Lecture"],
    });
  });

  it("emphasizes the next class, then any other event once no class is left", () => {
    expect(groups(items, "2026-12-28T14:30+08:00")).toEqual({
      ongoing: ["Lab"],
      next: "Badminton",
      later: [],
      finished: ["Lecture", "Study group"],
    });
    expect(groups(items, "2026-12-28T22:00+08:00")).toEqual({
      ongoing: [],
      next: null,
      later: [],
      finished: ["Lecture", "Study group", "Lab", "Badminton"],
    });
    expect(groups([], "2026-12-28T22:00+08:00")).toEqual({
      ongoing: [],
      next: null,
      later: [],
      finished: [],
    });
  });

  it("lists overlapping and simultaneous events in a stable order", () => {
    const { items: busy } = on("2026-12-28", "Asia/Kuala_Lumpur", [
      event("Zoology", "2026-12-28T10:00+08:00", "2026-12-28T11:00+08:00"),
      event("Algebra", "2026-12-28T10:00+08:00", "2026-12-28T11:00+08:00"),
      event("Reading", "2026-12-28T08:00+08:00", "2026-12-28T12:00+08:00", "study"),
      event("Tutorial", "2026-12-28T08:30+08:00", "2026-12-28T09:30+08:00"),
    ]);
    // A class under way comes before other events, even one that began earlier.
    expect(groups(busy, "2026-12-28T09:00+08:00")).toEqual({
      ongoing: ["Tutorial", "Reading"],
      next: "Algebra",
      later: ["Zoology"],
      finished: [],
    });
    expect(groups([...busy].reverse(), "2026-12-28T10:00+08:00").ongoing).toEqual([
      "Algebra",
      "Zoology",
      "Reading",
    ]);
  });
});

describe("events across midnight", () => {
  const zone = "Asia/Kuala_Lumpur";
  const overnight = event(
    "Overnight",
    "2026-12-28T22:00+08:00",
    "2026-12-29T02:00+08:00",
    "other",
  );
  const camp = event("Camp", "2026-12-27T08:00+08:00", "2026-12-30T08:00+08:00", "other");
  const untilMidnight = event(
    "Until midnight",
    "2026-12-28T23:00+08:00",
    "2026-12-29T00:00+08:00",
  );

  it("shows them on every local day they touch, with how they continue", () => {
    const events = [overnight, camp, untilMidnight];
    const monday = on("2026-12-28", zone, events).items;
    expect(monday.map((item) => [item.event.title, eventTimeLabel(item, zone)])).toEqual([
      ["Camp", "All day, continues"],
      ["Overnight", "10:00 PM, continues"],
      ["Until midnight", "11:00 PM–12:00 AM"],
    ]);
    const tuesday = on("2026-12-29", zone, events).items;
    expect(tuesday.map((item) => [item.event.title, eventTimeLabel(item, zone)])).toEqual(
      [
        ["Camp", "All day, continues"],
        ["Overnight", "Continues until 2:00 AM"],
      ],
    );
    expect(groups(tuesday, "2026-12-29T02:00+08:00")).toMatchObject({
      ongoing: ["Camp"],
      finished: ["Overnight"],
    });
  });

  it("follows the local day when daylight saving makes it 23 or 25 hours", () => {
    const newYork = "America/New_York";
    for (const [date, hours] of [
      ["2026-03-08", 23],
      ["2026-11-01", 25],
    ] as const) {
      const late = event("Late", `${date}T23:30-04:00`, `${date}T23:45-04:00`);
      const { start, end, items } = on(date, newYork, [late]);
      expect((end - start) / (60 * minute)).toBe(hours);
      expect(names(items)).toEqual(["Late"]);
      expect(nextScheduleChange([], start, end)).toBe(end);
    }
  });
});

describe("the next change", () => {
  const { items, end } = on("2026-12-28", "Asia/Kuala_Lumpur", [
    event("Lecture", "2026-12-28T09:00+08:00", "2026-12-28T11:00+08:00"),
    event("Overnight", "2026-12-28T22:00+08:00", "2026-12-29T02:00+08:00"),
  ]);
  const at = (time: string) => Date.parse(`2026-12-28T${time}+08:00`);

  it("is the next start, end or midnight, and never the current instant", () => {
    expect(nextScheduleChange(items, at("08:00"), end)).toBe(at("09:00"));
    expect(nextScheduleChange(items, at("09:00"), end)).toBe(at("11:00"));
    expect(nextScheduleChange(items, at("11:00"), end)).toBe(at("22:00"));
    // The overnight event ends tomorrow, so today's last change is midnight.
    expect(nextScheduleChange(items, at("22:00"), end)).toBe(end);
    expect(nextScheduleChange(items, end, end)).toBeNull();
  });
});
