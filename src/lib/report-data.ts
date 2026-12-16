import "server-only";
import {
  parseReport,
  parseStoredReports,
  previousInstant,
  resolveCurrentReport,
  type Report,
  type StoredReport,
} from "./reports";
import { taskClient } from "./task-data";

type Session = NonNullable<Awaited<ReturnType<typeof taskClient>>>;

/** `get_my_report` rejects null, infinite, future and pre-account instants with 22023. */
const unavailablePeriod = "22023";
const historyPageSize = 12;

async function fetchReport(session: Session, instant: string) {
  const { data, error } = await session.client.rpc("get_my_report", {
    period_at: instant,
  });
  if (error?.code === unavailablePeriod) return "unavailable" as const;
  if (error) throw new Error("Report unavailable");
  const report = parseReport(data);
  if (!report) throw new Error("Report response failed validation");
  return report;
}

async function session() {
  const verified = await taskClient();
  if (!verified) throw new Error("Report unavailable");
  return verified;
}

async function accountCreatedAt(session: Session) {
  const { data, error } = await session.client
    .from("profiles")
    .select("created_at")
    .eq("user_id", session.owner)
    .single();
  if (error || !data) throw new Error("Profile unavailable");
  return data.created_at;
}

const currentReport = (verified: Session) =>
  resolveCurrentReport(
    (instant) => fetchReport(verified, instant),
    () => accountCreatedAt(verified),
  );

/** The live report for the current period, as shown on the dashboard. */
export async function loadCurrentReport(): Promise<Report> {
  return currentReport(await session());
}

export type ReportPage =
  | { kind: "unavailable" }
  | {
      kind: "report";
      report: Report;
      /** Canonical start of the preceding period, null at the account's first period. */
      previous: string | null | "unknown";
      /** Canonical start of the following period, null for the current period. */
      next: string | null;
      history: StoredReport[] | null;
      historyCursor: string | null;
    };

/**
 * Loads the report containing `instant` (default: now) with its neighbours.
 *
 * The functions expose no period list: `list_my_reports` holds only periods
 * already finalized, so it cannot drive navigation. Periods are contiguous, so
 * the next period starts at this period's end. The previous period is resolved
 * through `get_my_report` itself: its canonical start comes from the response,
 * and a 22023 rejection marks the account's first period. Resolving an ended
 * period finalizes its snapshot, which is deterministic because a finalized
 * report is always computed at the period end.
 */
export async function loadReportPage(
  instant: string | undefined,
  historyBefore: string | undefined,
): Promise<ReportPage> {
  const verified = await session();
  const report = instant
    ? await fetchReport(verified, instant)
    : await currentReport(verified);
  if (report === "unavailable") return { kind: "unavailable" };

  const [previous, stored] = await Promise.all([
    fetchReport(verified, previousInstant(report)).then(
      (result) => (result === "unavailable" ? null : result.periodStart),
      () => "unknown" as const,
    ),
    verified.client
      .rpc("list_my_reports", {
        max_count: historyPageSize + 1,
        ...(historyBefore ? { before_start: historyBefore } : {}),
      })
      .then(({ data, error }) => (error ? null : parseStoredReports(data))),
  ]);
  return {
    kind: "report",
    report,
    previous,
    next: report.status === "final" ? report.periodEnd : null,
    history: stored && stored.slice(0, historyPageSize),
    historyCursor:
      stored && stored.length > historyPageSize
        ? stored[historyPageSize - 1].periodStart
        : null,
  };
}
