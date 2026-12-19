import { describe, expect, it } from "vitest";
import {
  dayBucketLabel,
  formatRate,
  irregularPeriodNote,
  parseReport,
  parseStoredReports,
  periodTitle,
  previousInstant,
  reportHref,
  reportSummary,
  requestedInstant,
  resolveCurrentReport,
  subjectLabel,
  type Report,
} from "@/lib/reports";

const hour = 3600000;
const subjectA = "5ab1ec70-0000-4000-8000-0000000000a1";
const removed = "5ab1ec70-0000-4000-8000-0000000000a2";
// Database timestamps arrive in PostgreSQL's JSON form.
const pg = (ms: number) => new Date(ms).toISOString().replace(".000Z", "+00:00");

/** Builds daily buckets from explicit boundaries, as the database returns them. */
function days(boundaries: number[], dates: string[], counts: number[]) {
  return dates.map((date, i) => ({
    date,
    starts_at: pg(boundaries[i]),
    ends_at: pg(boundaries[i + 1]),
    completed: counts[i] ?? 0,
  }));
}

// Kuala Lumpur week of 14–20 December 2026: Monday 00:00 is 13 Dec 16:00 UTC.
const klStart = Date.parse("2026-12-13T16:00:00Z");
const klWeek = Array.from({ length: 8 }, (_, i) => klStart + i * 24 * hour);
const klDates = [
  "2026-12-14",
  "2026-12-15",
  "2026-12-16",
  "2026-12-17",
  "2026-12-18",
  "2026-12-19",
  "2026-12-20",
];

function weekly(
  overrides: Record<string, unknown> = {},
  metrics: Record<string, unknown> = {},
) {
  return {
    status: "final",
    period_start: pg(klStart),
    period_end: pg(klStart + 168 * hour),
    reporting_timezone: "Asia/Kuala_Lumpur",
    local_start_date: "2026-12-14",
    local_end_date: "2026-12-20",
    metrics_version: 1,
    finalized_at: pg(klStart + 177 * hour),
    metrics: {
      completed_activity: 5,
      due: 6,
      due_completed: 4,
      due_on_time: 3,
      completion_rate: 0.6667,
      on_time_rate: 0.5,
      overdue_at_cutoff: 2,
      daily_activity: days(klWeek, klDates, [1, 0, 2, 1, 0, 1, 0]),
      subject_activity: [
        {
          subject: "available",
          subject_id: subjectA,
          name: "Fictional Algebra",
          completed: 2,
        },
        { subject: "unavailable", subject_id: removed, name: null, completed: 1 },
        { subject: "none", subject_id: null, name: null, completed: 2 },
      ],
      subject_due_progress: [
        {
          subject: "available",
          subject_id: subjectA,
          name: "Fictional Algebra",
          due: 3,
          completed: 3,
          on_time: 2,
        },
        {
          subject: "unavailable",
          subject_id: removed,
          name: null,
          due: 1,
          completed: 0,
          on_time: 0,
        },
        {
          subject: "none",
          subject_id: null,
          name: null,
          due: 2,
          completed: 1,
          on_time: 1,
        },
      ],
      ...metrics,
    },
    ...overrides,
  };
}

const empty = {
  completed_activity: 0,
  due: 0,
  due_completed: 0,
  due_on_time: 0,
  completion_rate: null,
  on_time_rate: null,
  overdue_at_cutoff: 0,
  daily_activity: days(klWeek, klDates, []),
  subject_activity: [],
  subject_due_progress: [],
};

describe("report contract validation", () => {
  it("accepts a finalized report and normalizes its instants", () => {
    const report = parseReport(weekly())!;
    expect(report).toMatchObject({
      status: "final",
      periodStart: "2026-12-13T16:00:00.000Z",
      periodEnd: "2026-12-20T16:00:00.000Z",
      finalizedAt: "2026-12-21T01:00:00.000Z",
      reportingTimezone: "Asia/Kuala_Lumpur",
    });
    expect(report.metrics.dailyActivity.map(({ completed }) => completed)).toEqual([
      1, 0, 2, 1, 0, 1, 0,
    ]);
    expect(report.metrics.subjectActivity.map(({ subject }) => subject)).toEqual([
      { kind: "available", id: subjectA, name: "Fictional Algebra" },
      { kind: "unavailable", id: removed, name: null },
      { kind: "none", id: null, name: null },
    ]);
  });

  it("accepts a provisional report whose cutoff lies inside the period", () => {
    const live = weekly({
      status: "provisional",
      finalized_at: undefined,
      cutoff: pg(klStart + 50 * hour),
    });
    expect(parseReport(live)).toMatchObject({
      status: "provisional",
      cutoff: "2026-12-15T18:00:00.000Z",
    });
    expect(parseReport({ ...live, cutoff: pg(klStart + 168 * hour) })).toBeNull();
    expect(parseReport({ ...live, cutoff: pg(klStart - 1000) })).toBeNull();
    expect(parseReport({ ...live, cutoff: undefined })).toBeNull();
  });

  it("accepts empty denominators only as null rates", () => {
    expect(parseReport(weekly({}, empty))?.metrics).toMatchObject({
      due: 0,
      completionRate: null,
      onTimeRate: null,
    });
    expect(parseReport(weekly({}, { ...empty, completion_rate: 0 }))).toBeNull();
    expect(parseReport(weekly({}, { completion_rate: null }))).toBeNull();
  });

  it.each([
    ["an unsupported metrics version", { metrics_version: 2 }, {}],
    ["an unknown status", { status: "draft" }, {}],
    ["a snapshot finalized before its period ended", { finalized_at: pg(klStart) }, {}],
    ["a reversed period", { period_end: pg(klStart) }, {}],
    ["a malformed local date", { local_end_date: "2026-12-32" }, {}],
    [
      "a local end date that disagrees with the buckets",
      { local_end_date: "2026-12-21" },
      {},
    ],
    ["a negative count", {}, { overdue_at_cutoff: -1 }],
    ["a fractional count", {}, { completed_activity: 5.5 }],
    ["more completions than due tasks", {}, { due_completed: 7 }],
    ["more on-time than completed tasks", {}, { due_on_time: 5 }],
    ["a rate that disagrees with its counts", {}, { completion_rate: 0.9 }],
    ["a rate above one", {}, { on_time_rate: 1.5 }],
    ["daily totals that disagree with activity", {}, { completed_activity: 6 }],
    [
      "a gap between daily buckets",
      {},
      {
        daily_activity: days(klWeek, klDates, [1, 0, 2, 1, 0, 1, 0]).map((day, i) =>
          i === 3 ? { ...day, starts_at: pg(klWeek[3] + hour) } : day,
        ),
      },
    ],
    [
      "buckets that stop before the period ends",
      {},
      {
        daily_activity: days(klWeek.slice(0, 7), klDates.slice(0, 6), [1, 0, 2, 1, 0, 1]),
      },
    ],
    [
      "an unavailable subject with a name",
      {},
      {
        subject_activity: [
          {
            subject: "available",
            subject_id: subjectA,
            name: "Fictional Algebra",
            completed: 2,
          },
          { subject: "unavailable", subject_id: removed, name: "Invented", completed: 1 },
          { subject: "none", subject_id: null, name: null, completed: 2 },
        ],
      },
    ],
    [
      "an available subject without a name",
      {},
      {
        subject_activity: [
          { subject: "available", subject_id: subjectA, name: null, completed: 3 },
          { subject: "none", subject_id: null, name: null, completed: 2 },
        ],
      },
    ],
    [
      "subject totals that disagree with the due cohort",
      {},
      {
        subject_due_progress: [
          {
            subject: "none",
            subject_id: null,
            name: null,
            due: 5,
            completed: 4,
            on_time: 3,
          },
        ],
      },
    ],
  ])("rejects %s", (_, overrides, metrics) => {
    expect(parseReport(weekly(overrides, metrics))).toBeNull();
  });

  it("rejects values that are not report objects", () => {
    for (const value of [null, undefined, "report", 1, [], { status: "final" }])
      expect(parseReport(value)).toBeNull();
  });

  it("validates stored report rows from list_my_reports", () => {
    const { status, ...row } = weekly();
    void status;
    const stored = parseStoredReports([{ ...row, id: subjectA, owner_id: removed }]);
    expect(stored).toHaveLength(1);
    expect(stored![0]).toMatchObject({
      periodStart: "2026-12-13T16:00:00.000Z",
      finalizedAt: "2026-12-21T01:00:00.000Z",
    });
    expect(parseStoredReports([])).toEqual([]);
    expect(parseStoredReports([{ ...row, finalized_at: null }])).toBeNull();
    expect(parseStoredReports({})).toBeNull();
  });
});

describe("irregular periods and daily buckets", () => {
  it("labels a regular week and notes nothing", () => {
    const report = parseReport(weekly())!;
    expect(periodTitle(report)).toBe("Week of 14 Dec – 20 Dec 2026");
    expect(irregularPeriodNote(report)).toBeNull();
    expect(
      dayBucketLabel(report.metrics.dailyActivity[0], report.reportingTimezone),
    ).toEqual({
      label: "Mon 14 Dec",
      note: null,
    });
  });

  it("describes a 160-hour transition period with a partial first day", () => {
    // Starts Monday 08:00 in Kuala Lumpur, so the first bucket is 16 hours.
    const start = klStart + 8 * hour;
    const boundaries = [start, ...klWeek.slice(1)];
    const report = parseReport(
      weekly(
        { period_start: pg(start) },
        { ...empty, daily_activity: days(boundaries, klDates, []) },
      ),
    )!;
    expect(periodTitle(report)).toBe("Period of 14 Dec – 20 Dec 2026");
    expect(irregularPeriodNote(report)).toBe(
      "This period lasts 160 hours instead of a full week, because of a reporting timezone change or a daylight saving transition.",
    );
    expect(dayBucketLabel(report.metrics.dailyActivity[0], "Asia/Kuala_Lumpur")).toEqual({
      label: "Mon 14 Dec",
      note: "16 hours, 8:00 AM to 12:00 AM",
    });
    expect(
      dayBucketLabel(report.metrics.dailyActivity[1], "Asia/Kuala_Lumpur").note,
    ).toBeNull();
  });

  it("describes a daylight saving week with a 23-hour day", () => {
    // New York clocks spring forward on Sunday 8 March 2026, so the week of
    // 2–8 March lasts 167 hours and its Sunday 23 hours.
    const start = Date.parse("2026-03-02T05:00:00Z");
    const boundaries = [0, 1, 2, 3, 4, 5, 6].map((i) => start + i * 24 * hour);
    boundaries.push(Date.parse("2026-03-09T04:00:00Z"));
    const dates = [
      "2026-03-02",
      "2026-03-03",
      "2026-03-04",
      "2026-03-05",
      "2026-03-06",
      "2026-03-07",
      "2026-03-08",
    ];
    const report = parseReport(
      weekly(
        {
          period_start: pg(start),
          period_end: pg(boundaries[7]),
          reporting_timezone: "America/New_York",
          local_start_date: "2026-03-02",
          local_end_date: "2026-03-08",
          finalized_at: pg(boundaries[7]),
        },
        { ...empty, daily_activity: days(boundaries, dates, []) },
      ),
    )!;
    expect(irregularPeriodNote(report)).toContain("167 hours");
    expect(dayBucketLabel(report.metrics.dailyActivity[6], "America/New_York")).toEqual({
      label: "Sun 8 Mar",
      note: "23 hours, 12:00 AM to 12:00 AM",
    });
  });
});

describe("formatting", () => {
  it("renders empty denominators as N/A and rates as percentages", () => {
    expect(formatRate(null)).toBe("N/A");
    expect(formatRate(0)).toBe("0%");
    expect(formatRate(0.6667)).toBe("66.7%");
    expect(formatRate(0.5)).toBe("50%");
    expect(formatRate(1)).toBe("100%");
  });

  it("labels subjects honestly without inventing removed names", () => {
    expect(
      subjectLabel({ kind: "available", id: subjectA, name: "Fictional Algebra" }),
    ).toBe("Fictional Algebra");
    expect(subjectLabel({ kind: "none", id: null, name: null })).toBe("No subject");
    expect(subjectLabel({ kind: "unavailable", id: removed, name: null })).toBe(
      "Removed subject",
    );
  });

  it("gives the dashboard and reports page the same headline figures", () => {
    const final = parseReport(weekly())!;
    expect(reportSummary(final)).toEqual([
      { label: "Tasks completed", value: "5" },
      { label: "Completion rate", value: "66.7%" },
      { label: "On-time rate", value: "50%" },
      { label: "Overdue at period end", value: "2" },
    ]);
    const live = parseReport(
      weekly({ status: "provisional", cutoff: pg(klStart + hour) }, empty),
    ) as Report;
    expect(reportSummary(live)).toEqual([
      { label: "Tasks completed", value: "0" },
      { label: "Completion rate", value: "N/A" },
      { label: "On-time rate", value: "N/A" },
      { label: "Overdue now", value: "0" },
    ]);
  });
});

describe("period navigation identifiers", () => {
  it("accepts only well-formed instants and canonicalizes them", () => {
    expect(requestedInstant(undefined)).toBeUndefined();
    expect(requestedInstant("2026-12-13T16:00:00+00:00")).toBe(
      "2026-12-13T16:00:00.000Z",
    );
    expect(requestedInstant("2026-12-14T00:00:00+08:00")).toBe(
      "2026-12-13T16:00:00.000Z",
    );
    for (const value of [
      "",
      "2026-12-14",
      "yesterday",
      "infinity",
      ["a", "b"],
      "2026-12-13T16:00:00",
    ])
      expect(requestedInstant(value)).toBeNull();
  });

  it("finds the previous period one millisecond before the canonical start", () => {
    expect(previousInstant({ periodStart: "2026-12-13T16:00:00.000Z" })).toBe(
      "2026-12-13T15:59:59.999Z",
    );
    expect(reportHref("2026-12-13T16:00:00.000Z")).toBe(
      "/reports?period=2026-12-13T16%3A00%3A00.000Z",
    );
  });
});

describe("current report resolution at boundaries", () => {
  const week = 168 * hour;
  // A boundary between two Kuala Lumpur weeks.
  const boundary = klStart + week;

  /**
   * Simulates get_my_report: weekly periods anchored at the boundary, 22023
   * for instants after the database clock or periods ending by account
   * creation, final for ended periods and provisional otherwise.
   */
  function database(databaseNow: number, createdAt: number) {
    const requests: string[] = [];
    const fetch = async (instant: string) => {
      requests.push(instant);
      const at = Date.parse(instant);
      const start = boundary + Math.floor((at - boundary) / week) * week;
      const end = start + week;
      if (at > databaseNow || end <= createdAt) return "unavailable" as const;
      return {
        status: end <= databaseNow ? "final" : "provisional",
        periodStart: new Date(start).toISOString(),
        periodEnd: new Date(end).toISOString(),
      } as Report;
    };
    return { fetch, requests, created: async () => new Date(createdAt).toISOString() };
  }
  const longAgo = boundary - 30 * week;

  it("uses one request away from boundaries", async () => {
    const db = database(boundary + 3 * hour, longAgo);
    const report = await resolveCurrentReport(db.fetch, db.created, boundary + 3 * hour);
    expect(report).toMatchObject({
      status: "provisional",
      periodStart: pg(boundary).replace("+00:00", ".000Z"),
    });
    expect(db.requests).toHaveLength(1);
  });

  it("moves past a period that ended within the clock allowance", async () => {
    // 400 ms after the boundary, now − 1 s still falls in the ended week.
    const now = boundary + 400;
    const db = database(now, longAgo);
    const report = await resolveCurrentReport(db.fetch, db.created, now);
    expect(report.status).toBe("provisional");
    expect(Date.parse(report.periodStart)).toBe(boundary);
    expect(db.requests).toEqual([
      new Date(now - 1000).toISOString(),
      new Date(boundary).toISOString(),
    ]);
  });

  it("moves forward when the database clock has passed a boundary the application has not", async () => {
    const now = boundary - 500;
    const db = database(boundary + 2000, longAgo);
    const report = await resolveCurrentReport(db.fetch, db.created, now);
    expect(report.status).toBe("provisional");
    expect(Date.parse(report.periodStart)).toBe(boundary);
  });

  it("falls back to an earlier instant when the application clock runs ahead", async () => {
    const now = boundary + 3 * hour;
    const db = database(now - 5000, longAgo);
    const report = await resolveCurrentReport(db.fetch, db.created, now);
    expect(report.status).toBe("provisional");
    expect(db.requests).toEqual([
      new Date(now - 1000).toISOString(),
      new Date(now - 60000).toISOString(),
    ]);
  });

  it("serves an account created just after a boundary", async () => {
    const created = boundary + 300;
    const now = boundary + 500;
    const db = database(now, created);
    const report = await resolveCurrentReport(db.fetch, db.created, now);
    expect(report.status).toBe("provisional");
    expect(Date.parse(report.periodStart)).toBe(boundary);
    // Both early instants precede the account; its creation instant does not.
    expect(db.requests.at(-1)).toBe(new Date(created).toISOString());
  });

  it("serves a brand-new account whose clock runs well ahead of the database", async () => {
    const created = boundary + 3 * hour;
    const now = created + 2 * 60000;
    const db = database(created + 1000, created);
    const report = await resolveCurrentReport(db.fetch, db.created, now);
    expect(report.status).toBe("provisional");
  });

  it("fails rather than presenting an ended period as current", async () => {
    const ended = { status: "final", periodEnd: pg(boundary) } as unknown as Report;
    await expect(
      resolveCurrentReport(
        async () => ended,
        async () => pg(longAgo),
        boundary + hour,
      ),
    ).rejects.toThrow("Current report unavailable");
    await expect(
      resolveCurrentReport(
        async () => "unavailable",
        async () => pg(longAgo),
        boundary + hour,
      ),
    ).rejects.toThrow("Current report unavailable");
  });
});
