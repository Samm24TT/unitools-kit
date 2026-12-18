import { isCalendarDate } from "./planner.ts";
import { product } from "./product.ts";
import { formatRate, irregularPeriodNote, periodTitle, reportHref } from "./reports.ts";

/**
 * Weekly report email renderer.
 *
 * Renders the immutable totals-only payload that the database stores for each
 * email (unitools_private.email_payload, version 1). Every figure comes from
 * the finalized report; nothing is recalculated. Output depends only on the
 * inputs, so a retry renders byte-identical content, which the delivery
 * protocol requires.
 *
 * Versioning: REPORT_EMAIL_TEMPLATE_VERSION names this exact output. Any change
 * to the rendered subject, HTML, text or headers must increment it. The
 * database records a hash of the first request for each email and refuses a
 * retry whose request differs, so a version change deployed between attempts
 * fails that email rather than sending a different one; deploy template
 * changes outside Monday delivery windows. Payloads carry their own version,
 * and the renderer accepts only the payload versions it knows.
 */
export const REPORT_EMAIL_TEMPLATE_VERSION = 1;
const supportedPayloadVersion = 1;

export type ReportEmailPayload = {
  version: 1;
  periodStart: string;
  periodEnd: string;
  reportingTimezone: string;
  localStartDate: string;
  localEndDate: string;
  completedActivity: number;
  due: number;
  dueCompleted: number;
  dueOnTime: number;
  completionRate: number | null;
  onTimeRate: number | null;
  overdueAtCutoff: number;
};

export type RenderedReportEmail = {
  templateVersion: number;
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
};

const payloadKeys = [
  "version",
  "period_start",
  "period_end",
  "reporting_timezone",
  "local_start_date",
  "local_end_date",
  "completed_activity",
  "due",
  "due_completed",
  "due_on_time",
  "completion_rate",
  "on_time_rate",
  "overdue_at_cutoff",
].sort();

const count = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const rate = (value: unknown): value is number | null =>
  value === null ||
  (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1);
const instant = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}(:?\d{2})?)$/.test(
    value,
  ) &&
  Number.isFinite(Date.parse(value));
// IANA identifiers only, which also keeps the value safe to display.
const zone = (value: unknown): value is string =>
  typeof value === "string" && /^(UTC|[A-Za-z]+(\/[A-Za-z0-9_+-]+)+)$/.test(value);

/**
 * Validates a stored email payload. Accepts exactly the version 1 keys, so a
 * payload carrying anything else, such as student-written text, is refused.
 */
export function parseReportEmailPayload(value: unknown): ReportEmailPayload | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const fields = value as Record<string, unknown>;
  if (Object.keys(fields).sort().join() !== payloadKeys.join()) return null;
  const {
    version,
    period_start,
    period_end,
    reporting_timezone,
    local_start_date,
    local_end_date,
    completed_activity,
    due,
    due_completed,
    due_on_time,
    completion_rate,
    on_time_rate,
    overdue_at_cutoff,
  } = fields;
  if (
    version !== supportedPayloadVersion ||
    !instant(period_start) ||
    !instant(period_end) ||
    Date.parse(period_end) <= Date.parse(period_start) ||
    !zone(reporting_timezone) ||
    typeof local_start_date !== "string" ||
    typeof local_end_date !== "string" ||
    !isCalendarDate(local_start_date) ||
    !isCalendarDate(local_end_date) ||
    local_end_date < local_start_date ||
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
  return {
    version: 1,
    periodStart: new Date(period_start).toISOString(),
    periodEnd: new Date(period_end).toISOString(),
    reportingTimezone: reporting_timezone,
    localStartDate: local_start_date,
    localEndDate: local_end_date,
    completedActivity: completed_activity,
    due,
    dueCompleted: due_completed,
    dueOnTime: due_on_time,
    completionRate: completion_rate,
    onTimeRate: on_time_rate,
    overdueAtCutoff: overdue_at_cutoff,
  };
}

/**
 * Accepts only an HTTPS URL, or HTTP on a loopback host for local previews,
 * without credentials or a fragment.
 */
export function trustedUrl(value: string): URL | null {
  const url = URL.parse(value);
  if (!url || url.username || url.password || url.hash) return null;
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) return null;
  return url;
}

export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Monochrome light palette from the design system, with AA contrast on white.
const colors = {
  page: "#f5f5f5",
  card: "#ffffff",
  text: "#0a0a0a",
  muted: "#525252",
  border: "#e5e5e5",
};
const fonts = "Poppins, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/**
 * Renders a weekly report email. Throws for an invalid payload or untrusted
 * URL rather than sending a partial email. appUrl is the application origin;
 * unsubscribeUrl is the unsubscribe link shown in the email, when the sender
 * has issued one. oneClickUnsubscribeUrl is the RFC 8058 endpoint named in
 * the List-Unsubscribe header; it defaults to unsubscribeUrl and requires it.
 */
export function renderReportEmail(input: {
  payload: unknown;
  appUrl: string;
  unsubscribeUrl?: string;
  oneClickUnsubscribeUrl?: string;
}): RenderedReportEmail {
  const payload = parseReportEmailPayload(input.payload);
  if (!payload) throw new Error("Report email payload failed validation");
  const app = trustedUrl(input.appUrl);
  if (!app || app.pathname !== "/" || app.search)
    throw new Error("The application URL must be a trusted origin");
  const unsubscribe =
    input.unsubscribeUrl === undefined ? null : trustedUrl(input.unsubscribeUrl);
  if (input.unsubscribeUrl !== undefined && !unsubscribe)
    throw new Error("The unsubscribe URL must be trusted");
  const oneClick =
    input.oneClickUnsubscribeUrl === undefined
      ? unsubscribe
      : trustedUrl(input.oneClickUnsubscribeUrl);
  if (input.oneClickUnsubscribeUrl !== undefined && (!oneClick || !unsubscribe))
    throw new Error(
      "The one-click unsubscribe URL must be trusted and needs an unsubscribe link",
    );

  const reportUrl = new URL(reportHref(payload.periodStart), app.origin).href;
  const settingsUrl = new URL("/settings", app.origin).href;
  const title = periodTitle(payload);
  const irregular = irregularPeriodNote(payload);
  const subject = `Your ${product.name} weekly report: ${title.replace(/^(Week|Period) of /, "")}`;
  const noneDue = payload.due === 0;
  const dueLine = noneDue
    ? "No tasks were due in this period."
    : `${payload.dueCompleted} of ${payload.due} due ${payload.due === 1 ? "task" : "tasks"} completed, ${payload.dueOnTime} on time`;
  const rows: [string, string][] = [
    ["Tasks completed", String(payload.completedActivity)],
    ["Due-task progress", dueLine],
    ["Completion rate", formatRate(payload.completionRate)],
    ["On-time rate", formatRate(payload.onTimeRate)],
    ["Overdue at period end", String(payload.overdueAtCutoff)],
  ];
  const notes = [
    ...(irregular ? [irregular] : []),
    ...(noneDue ? ["N/A means no tasks were due, so there is no rate to show."] : []),
    `Times and dates use your reporting timezone, ${payload.reportingTimezone}.`,
  ];
  const optOut = unsubscribe
    ? "To stop these emails, unsubscribe below or turn off weekly emails in Settings."
    : "To stop these emails, turn off weekly emails in Settings.";
  const why = `You receive this because you turned on weekly report emails in ${product.name}. It contains totals only.`;

  const text = [
    `${product.name} weekly report`,
    title,
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    ...notes,
    "",
    `View your full report (sign-in required): ${reportUrl}`,
    "",
    why,
    optOut,
    `Manage email preferences: ${settingsUrl}`,
    ...(unsubscribe ? [`Unsubscribe: ${unsubscribe.href}`] : []),
    "",
  ].join("\n");

  const e = escapeHtml;
  const cell = `font-family:${fonts};font-size:15px;line-height:22px;padding:10px 0;border-top:1px solid ${colors.border};`;
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${e(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${colors.page};color:${colors.text};">
<div style="display:none;max-height:0;overflow:hidden;">${e(`${title}: ${payload.completedActivity} tasks completed.`)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${colors.page};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;background:${colors.card};border:1px solid ${colors.border};border-radius:12px;">
<tr><td style="padding:24px;font-family:${fonts};color:${colors.text};">
<p style="margin:0 0 4px;font-size:13px;line-height:18px;color:${colors.muted};font-weight:600;">${e(product.name)}</p>
<h1 style="margin:0 0 16px;font-size:20px;line-height:28px;font-weight:600;color:${colors.text};">${e(title)}</h1>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${rows
  .map(
    ([label, value]) =>
      `<tr><td style="${cell}color:${colors.muted};">${e(label)}</td><td align="right" style="${cell}font-weight:600;color:${colors.text};">${e(value)}</td></tr>`,
  )
  .join("\n")}
</table>
${notes.map((note) => `<p style="margin:12px 0 0;font-size:13px;line-height:20px;color:${colors.muted};">${e(note)}</p>`).join("\n")}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0;">
<tr><td style="background:${colors.text};border-radius:8px;"><a href="${e(reportUrl)}" style="display:inline-block;padding:12px 18px;font-family:${fonts};font-size:15px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;">View your full report</a></td></tr>
</table>
<p style="margin:8px 0 0;font-size:13px;line-height:20px;color:${colors.muted};">Sign-in required.</p>
<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid ${colors.border};font-size:13px;line-height:20px;color:${colors.muted};">${e(why)} ${e(optOut)}</p>
<p style="margin:8px 0 0;font-size:13px;line-height:20px;"><a href="${e(settingsUrl)}" style="color:${colors.text};text-decoration:underline;">Manage email preferences</a>${unsubscribe ? ` &middot; <a href="${e(unsubscribe.href)}" style="color:${colors.text};text-decoration:underline;">Unsubscribe</a>` : ""}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;

  const headers: Record<string, string> = {
    "X-UniTools-Template": `report-email-${REPORT_EMAIL_TEMPLATE_VERSION}`,
  };
  if (oneClick) {
    headers["List-Unsubscribe"] = `<${oneClick.href}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }
  return { templateVersion: REPORT_EMAIL_TEMPLATE_VERSION, subject, html, text, headers };
}

/** Fictional payloads for local previews and tests only. */
export const sampleReportEmailPayloads = {
  week: {
    version: 1,
    period_start: "2026-12-13T16:00:00+00:00",
    period_end: "2026-12-20T16:00:00+00:00",
    reporting_timezone: "Asia/Kuala_Lumpur",
    local_start_date: "2026-12-14",
    local_end_date: "2026-12-20",
    completed_activity: 5,
    due: 6,
    due_completed: 4,
    due_on_time: 3,
    completion_rate: 0.6667,
    on_time_rate: 0.5,
    overdue_at_cutoff: 2,
  },
  empty: {
    version: 1,
    period_start: "2026-12-06T16:00:00+00:00",
    period_end: "2026-12-13T08:00:00+00:00",
    reporting_timezone: "Asia/Kuala_Lumpur",
    local_start_date: "2026-12-07",
    local_end_date: "2026-12-13",
    completed_activity: 0,
    due: 0,
    due_completed: 0,
    due_on_time: 0,
    completion_rate: null,
    on_time_rate: null,
    overdue_at_cutoff: 0,
  },
} as const;
