import { describe, expect, it } from "vitest";
import {
  addDays,
  calendarDay,
  clockTime,
  deadlineLabel,
  fullDay,
  localDate,
  relativeDay,
} from "@/lib/dates";

const kl = "Asia/Kuala_Lumpur";
const newYork = "America/New_York";

describe("readable dates and times", () => {
  it("uses the 12-hour clock in the workspace timezone", () => {
    expect(clockTime("2026-12-20T15:59:00Z", kl)).toBe("11:59 PM");
    expect(clockTime("2026-12-20T16:00:00Z", kl)).toBe("12:00 AM");
    expect(clockTime("2026-12-20T04:00:00Z", kl)).toBe("12:00 PM");
    expect(clockTime("2026-12-20T01:05:00Z", kl)).toBe("9:05 AM");
    expect(clockTime("2026-12-20T01:05:00Z", newYork)).toBe("8:05 PM");
  });

  it("names days relative to today and shows other years in full", () => {
    expect(relativeDay("2026-12-19", "2026-12-19")).toBe("Today");
    expect(relativeDay("2026-12-20", "2026-12-19")).toBe("Tomorrow");
    expect(relativeDay("2026-12-18", "2026-12-19")).toBe("Yesterday");
    expect(relativeDay("2026-12-23", "2026-12-19")).toBe("Wed 23 Dec");
    expect(relativeDay("2027-01-04", "2026-12-19")).toBe("Mon 4 Jan 2027");
    expect(relativeDay("2027-01-01", "2026-12-31")).toBe("Tomorrow");
    expect(calendarDay("2026-12-21")).toBe("Mon 21 Dec 2026");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("writes a day in full", () => {
    expect(fullDay("2026-12-26")).toBe("Saturday, 26 December 2026");
    expect(fullDay("2027-01-01")).toBe("Friday, 1 January 2027");
    expect(fullDay("2028-02-29")).toBe("Tuesday, 29 February 2028");
  });

  it("decides the day by the workspace timezone, not by UTC", () => {
    // 00:30 on 20 December in Kuala Lumpur is still 19 December in UTC.
    const now = new Date("2026-12-19T16:30:00Z");
    expect(localDate(now, kl)).toBe("2026-12-20");
    expect(deadlineLabel("2026-12-20T15:59:00Z", kl, now)).toBe("Today, 11:59 PM");
    expect(deadlineLabel("2026-12-20T16:00:00Z", kl, now)).toBe("Tomorrow, 12:00 AM");
    expect(deadlineLabel("2026-12-20T15:59:00Z", newYork, now)).toBe(
      "Tomorrow, 10:59 AM",
    );
  });

  it("counts calendar days across a daylight saving change", () => {
    // Clocks go back on 1 November 2026 in New York, making a 25-hour day.
    const now = new Date("2026-11-01T04:30:00Z");
    expect(deadlineLabel("2026-11-02T04:30:00Z", newYork, now)).toBe("Today, 11:30 PM");
    expect(deadlineLabel("2026-11-02T05:30:00Z", newYork, now)).toBe(
      "Tomorrow, 12:30 AM",
    );
  });
});
