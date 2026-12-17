import { dayLabel, isCalendarDate, localTime } from "./planner.ts";

/**
 * The weekly report contract returned by `get_my_report` (metrics version 1).
 * The database is authoritative for periods, buckets and every metric; this
 * module only validates the response and formats it for display.
 */

export type ReportSubject =
  | { kind: "none"; id: null; name: null }
  | { kind: "available"; id: string; name: string }
  | { kind: "unavailable"; id: string; name: null };

export type DailyActivity = {
  date: string;
  startsAt: string;
  endsAt: string;
  completed: number;
};

export type SubjectActivity = { subject: ReportSubject; completed: number };
export type SubjectDueProgress = {
  subject: ReportSubject;
  due: number;
  completed: number;
  onTime: number;
};

export type ReportMetrics = {
  completedActivity: number;
  due: number;
  dueCompleted: number;
  dueOnTime: number;
  completionRate: number | null;
  onTimeRate: number | null;
  overdueAtCutoff: number;
  dailyActivity: DailyActivity[];
  subjectActivity: SubjectActivity[];
  subjectDueProgress: SubjectDueProgress[];
};

type ReportPeriod = {
  periodStart: string;
  periodEnd: string;
  reportingTimezone: string;
  localStartDate: string;
  localEndDate: string;
  metrics: ReportMetrics;
};

export type Report = ReportPeriod &
  ({ status: "provisional"; cutoff: string } | { status: "final"; finalizedAt: string });

export type StoredReport = ReportPeriod & { finalizedAt: string };

export const supportedMetricsVersion = 1;

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const count = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const rate = (value: unknown): value is number | null =>
  value === null ||
  (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1);
const uuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const calendarDate = (value: unknown): value is string =>
  typeof value === "string" && isCalendarDate(value);
const instantPattern =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}(:?\d{2})?)$/;
const instant = (value: unknown): value is string =>
  typeof value === "string" && instantPattern.test(value) && isFinite(Date.parse(value));
const text = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

/** Normalizes a database timestamp to an ISO instant (millisecond precision). */
const iso = (value: string) => new Date(value).toISOString();

function parseSubject(value: Fields): ReportSubject | null {
  if (value.subject === "none" && value.subject_id === null && value.name === null)
    return { kind: "none", id: null, name: null };
  if (value.subject === "available" && uuid(value.subject_id) && text(value.name))
    return { kind: "available", id: value.subject_id, name: value.name };
  if (value.subject === "unavailable" && uuid(value.subject_id) && value.name === null)
    return { kind: "unavailable", id: value.subject_id, name: null };
  return null;
}

function parseList<T>(value: unknown, item: (entry: Fields) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const parsed: T[] = [];
  for (const entry of value) {
    const result = isObject(entry) ? item(entry) : null;
    if (result === null) return null;
    parsed.push(result);
  }
  return parsed;
}

function parseMetrics(value: unknown, start: number, end: number): ReportMetrics | null {
  if (!isObject(value)) return null;
  const {
    completed_activity,
    due,
    due_completed,
    due_on_time,
    completion_rate,
    on_time_rate,
    overdue_at_cutoff,
  } = value;
  if (
    !count(completed_activity) ||
    !count(due) ||
    !count(due_completed) ||
    !count(due_on_time) ||
    !count(overdue_at_cutoff) ||
    !rate(completion_rate) ||
    !rate(on_time_rate) ||
    due_completed > due ||
    due_on_time > due_completed ||
    (due === 0) !== (completion_rate === null) ||
    (due === 0) !== (on_time_rate === null) ||
    (due > 0 &&
      (Math.abs(completion_rate! - due_completed / due) > 0.00005 ||
        Math.abs(on_time_rate! - due_on_time / due) > 0.00005))
  )
    return null;

  const dailyActivity = parseList(value.daily_activity, (day) =>
    calendarDate(day.date) &&
    instant(day.starts_at) &&
    instant(day.ends_at) &&
    count(day.completed)
      ? {
          date: day.date,
          startsAt: iso(day.starts_at),
          endsAt: iso(day.ends_at),
          completed: day.completed,
        }
      : null,
  );
  // Buckets must tile the period in order, with no gaps or overlaps.
  if (!dailyActivity?.length) return null;
  let boundary = start;
  for (const day of dailyActivity) {
    const dayStart = Date.parse(day.startsAt);
    const dayEnd = Date.parse(day.endsAt);
    if (dayStart !== boundary || dayEnd <= dayStart) return null;
    boundary = dayEnd;
  }
  if (boundary !== end) return null;
  if (
    dailyActivity.reduce((total, day) => total + day.completed, 0) !== completed_activity
  )
    return null;

  const subjectActivity = parseList(value.subject_activity, (group) => {
    const subject = parseSubject(group);
    return subject && count(group.completed) && group.completed > 0
      ? { subject, completed: group.completed }
      : null;
  });
  const subjectDueProgress = parseList(value.subject_due_progress, (group) => {
    const subject = parseSubject(group);
    return subject &&
      count(group.due) &&
      count(group.completed) &&
      count(group.on_time) &&
      group.due > 0 &&
      group.completed <= group.due &&
      group.on_time <= group.completed
      ? { subject, due: group.due, completed: group.completed, onTime: group.on_time }
      : null;
  });
  if (!subjectActivity || !subjectDueProgress) return null;
  const sum = <T>(items: T[], pick: (item: T) => number) =>
    items.reduce((total, item) => total + pick(item), 0);
  if (
    sum(subjectActivity, (group) => group.completed) !== completed_activity ||
    sum(subjectDueProgress, (group) => group.due) !== due ||
    sum(subjectDueProgress, (group) => group.completed) !== due_completed ||
    sum(subjectDueProgress, (group) => group.onTime) !== due_on_time
  )
    return null;

  return {
    completedActivity: completed_activity,
    due,
    dueCompleted: due_completed,
    dueOnTime: due_on_time,
    completionRate: completion_rate,
    onTimeRate: on_time_rate,
    overdueAtCutoff: overdue_at_cutoff,
    dailyActivity,
    subjectActivity,
    subjectDueProgress,
  };
}

function parsePeriod(value: Fields): ReportPeriod | null {
  const {
    period_start,
    period_end,
    reporting_timezone,
    local_start_date,
    local_end_date,
    metrics_version,
  } = value;
  if (
    metrics_version !== supportedMetricsVersion ||
    !instant(period_start) ||
    !instant(period_end) ||
    !text(reporting_timezone) ||
    !calendarDate(local_start_date) ||
    !calendarDate(local_end_date) ||
    local_end_date < local_start_date
  )
    return null;
  const start = Date.parse(period_start);
  const end = Date.parse(period_end);
  if (end <= start) return null;
  const metrics = parseMetrics(value.metrics, start, end);
  if (!metrics) return null;
  if (
    metrics.dailyActivity[0].date !== local_start_date ||
    metrics.dailyActivity.at(-1)!.date !== local_end_date
  )
    return null;
  return {
    periodStart: iso(period_start),
    periodEnd: iso(period_end),
    reportingTimezone: reporting_timezone,
    localStartDate: local_start_date,
    localEndDate: local_end_date,
    metrics,
  };
}

/** Validates a `get_my_report` response. Returns null for anything off-contract. */
export function parseReport(value: unknown): Report | null {
  if (!isObject(value)) return null;
  const period = parsePeriod(value);
  if (!period) return null;
  const end = Date.parse(period.periodEnd);
  if (value.status === "provisional" && instant(value.cutoff)) {
    const cutoff = Date.parse(value.cutoff);
    return cutoff >= Date.parse(period.periodStart) && cutoff < end
      ? { ...period, status: "provisional", cutoff: iso(value.cutoff) }
      : null;
  }
  if (value.status === "final" && instant(value.finalized_at)) {
    return Date.parse(value.finalized_at) >= end
      ? { ...period, status: "final", finalizedAt: iso(value.finalized_at) }
      : null;
  }
  return null;
}

/** Validates `list_my_reports` rows. Returns null if any row is off-contract. */
export function parseStoredReports(value: unknown): StoredReport[] | null {
  if (!Array.isArray(value)) return null;
  const reports: StoredReport[] = [];
  for (const row of value) {
    if (!isObject(row) || !instant(row.finalized_at)) return null;
    const period = parsePeriod(row);
    if (!period || Date.parse(row.finalized_at) < Date.parse(period.periodEnd))
      return null;
    reports.push({ ...period, finalizedAt: iso(row.finalized_at) });
  }
  return reports;
}

/**
 * Parses a `?period=` search parameter: any instant inside the requested
 * period, normally its canonical UTC start. Returns null for malformed input.
 */
export function requestedInstant(value: string | string[] | undefined) {
  if (value === undefined) return undefined;
  return typeof value === "string" && instant(value) ? iso(value) : null;
}

/**
 * An instant inside the preceding period. Period boundaries are whole seconds,
 * so one millisecond before the canonical start always falls in the previous one.
 */
export function previousInstant(report: Pick<Report, "periodStart">) {
  return new Date(Date.parse(report.periodStart) - 1).toISOString();
}

export const reportHref = (periodStart: string) =>
  `/reports?period=${encodeURIComponent(periodStart)}`;

/** Rates arrive rounded to four decimals; empty denominators arrive as null. */
export function formatRate(value: number | null) {
  return value === null ? "N/A" : `${Math.round(value * 1000) / 10}%`;
}

export const hoursBetween = (start: string, end: string) =>
  Math.round((Date.parse(end) - Date.parse(start)) / 360000) / 10;

const week = 168;

/** The labels a period title needs; reports and emails share it. */
export type PeriodLabels = Pick<
  ReportPeriod,
  "periodStart" | "periodEnd" | "localStartDate" | "localEndDate"
>;

export function periodTitle(report: PeriodLabels) {
  const range = `${dayLabel(report.localStartDate, { day: "numeric", month: "short" })} – ${dayLabel(
    report.localEndDate,
    { day: "numeric", month: "short", year: "numeric" },
  )}`;
  return hoursBetween(report.periodStart, report.periodEnd) === week
    ? `Week of ${range}`
    : `Period of ${range}`;
}

/** Describes a period that is not a regular 168-hour week, or null. */
export function irregularPeriodNote(report: PeriodLabels) {
  const hours = hoursBetween(report.periodStart, report.periodEnd);
  return hours === week
    ? null
    : `This period lasts ${hours} hours instead of a full week, because of a reporting timezone change or a daylight saving transition.`;
}

/** Labels a daily bucket, noting any bucket that is not a whole 24-hour day. */
export function dayBucketLabel(day: DailyActivity, timeZone: string) {
  const label = dayLabel(day.date, { weekday: "short", day: "numeric", month: "short" });
  const hours = hoursBetween(day.startsAt, day.endsAt);
  if (hours === 24) return { label, note: null };
  return {
    label,
    note: `${hours} hours, ${localTime(day.startsAt, timeZone)} to ${localTime(day.endsAt, timeZone)}`,
  };
}

export function subjectLabel(subject: ReportSubject) {
  if (subject.kind === "available") return subject.name;
  if (subject.kind === "none") return "No subject";
  return "Removed subject";
}

export function formatInstant(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}

/** The headline figures shared by the reports page and the dashboard. */
export function reportSummary(report: Report) {
  const { metrics } = report;
  return [
    { label: "Tasks completed", value: String(metrics.completedActivity) },
    { label: "Completion rate", value: formatRate(metrics.completionRate) },
    { label: "On-time rate", value: formatRate(metrics.onTimeRate) },
    {
      label: report.status === "final" ? "Overdue at period end" : "Overdue now",
      value: String(metrics.overdueAtCutoff),
    },
  ];
}

type ReportFetch = (instant: string) => Promise<Report | "unavailable">;

/**
 * Resolves the live report for the current period without a database "now".
 *
 * `get_my_report` takes an instant, rejects instants after its own clock and
 * rejects periods that ended before the account existed, both with 22023. The
 * request starts a second early to tolerate clock skew, which can land in the
 * previous period just after a boundary (a final report) or, for an account
 * created just after a boundary, in a period before the account (a rejection).
 *
 * A final report proves the database clock has reached its period end, so the
 * period starting there is always valid to request. A rejection falls back to
 * an earlier instant for larger skew, then to the account's creation instant,
 * which is never in the future and always inside the first period.
 */
export async function resolveCurrentReport(
  fetchReport: ReportFetch,
  accountCreatedAt: () => Promise<string>,
  now = Date.now(),
): Promise<Report> {
  let report: Report | "unavailable" = "unavailable";
  for (const instant of [
    () => new Date(now - 1000).toISOString(),
    () => new Date(now - 60000).toISOString(),
    accountCreatedAt,
  ]) {
    report = await fetchReport(await instant());
    if (report !== "unavailable") break;
  }
  // Each final report moves one period forward; a few steps cover any skew
  // and the creation fallback for a recently created account.
  for (let step = 0; report !== "unavailable" && report.status === "final"; step++) {
    if (step === 4) throw new Error("Current report unavailable");
    report = await fetchReport(report.periodEnd);
  }
  if (report === "unavailable") throw new Error("Current report unavailable");
  return report;
}
