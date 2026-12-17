import "server-only";
import {
  parseReport,
  parseStoredReports,
  previousInstant,
  resolveCurrentReport,
  type Report,
  type StoredReport,
} from "./reports";
import { isWeeklyEmailDeliveryConfigured, type DeliveryRecord } from "./email-delivery";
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
      email: ReportEmailState;
    };

export type ReportEmailState = {
  configured: boolean;
  /** The student's preference, or null when it could not be read. */
  enabled: boolean | null;
  /**
   * This report's email, for finalized reports only: null when none exists,
   * "unavailable" when it could not be read.
   */
  delivery: DeliveryRecord | null | "unavailable";
};

/**
 * Reads email delivery state using only student-readable fields: the
 * preference from the profile and the status columns granted on
 * email_deliveries. Identifiers, hashes, reasons and provider data are never
 * selected.
 */
async function loadEmailState(
  verified: Session,
  report: Report,
): Promise<ReportEmailState> {
  const configured = isWeeklyEmailDeliveryConfigured(process.env.WEEKLY_EMAIL_DELIVERY);
  const profile = verified.client
    .from("profiles")
    .select("weekly_email_enabled")
    .eq("user_id", verified.owner)
    .single()
    .then(({ data, error }) => (error || !data ? null : data.weekly_email_enabled));
  const delivery: Promise<DeliveryRecord | null | "unavailable"> =
    report.status !== "final"
      ? Promise.resolve(null)
      : (async () => {
          const stored = await verified.client
            .from("weekly_reports")
            .select("id")
            .eq("owner_id", verified.owner)
            .eq("period_start", report.periodStart)
            .maybeSingle();
          if (stored.error) return "unavailable";
          if (!stored.data) return null;
          const { data, error } = await verified.client
            .from("email_deliveries")
            .select("status, scheduled_for, accepted_at, delivered_at")
            .eq("report_id", stored.data.id)
            .maybeSingle();
          return error ? "unavailable" : data;
        })().catch(() => "unavailable" as const);
  const [enabled, record] = await Promise.all([profile, delivery]);
  return { configured, enabled, delivery: record };
}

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

  const [previous, stored, email] = await Promise.all([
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
    loadEmailState(verified, report),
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
    email,
  };
}
