import { ChevronLeft, ChevronRight, History, Mail } from "lucide-react";
import Link from "next/link";
import { ActivityChart } from "@/components/charts/activity-chart";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { deliveryStatusView } from "@/lib/email-delivery";
import { dayLabel } from "@/lib/planner";
import type { ReportEmailState, ReportPage } from "@/lib/report-data";
import {
  dayBucketLabel,
  formatInstant,
  formatRate,
  irregularPeriodNote,
  periodTitle,
  previousInstant,
  reportHref,
  reportSummary,
  subjectLabel,
  type Report,
  type ReportSubject,
} from "@/lib/reports";

const navLink =
  "inline-flex min-h-11 items-center gap-1 rounded-md border border-input px-3 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const inactiveLink = `${navLink} text-muted-foreground`;

/** Headline figures, shared with the dashboard so both always agree. */
export function ReportSummary({ report, label }: { report: Report; label: string }) {
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label={label}>
      {reportSummary(report).map(({ label: term, value }) => (
        <Card key={term} className="gap-1 p-4">
          <dt>{term}</dt>
          <dd className="text-xl font-semibold">{value}</dd>
        </Card>
      ))}
    </dl>
  );
}

export function ReportStatus({ report }: { report: Report }) {
  const zone = report.reportingTimezone;
  return report.status === "provisional" ? (
    <p className="flex flex-wrap items-center gap-2">
      <Badge variant="outline">Live</Badge>
      <span>
        In progress. Figures update until {formatInstant(report.periodEnd, zone)}.
      </span>
    </p>
  ) : (
    <p className="flex flex-wrap items-center gap-2">
      <Badge>Final</Badge>
      <span>
        Snapshot finalized{" "}
        <time dateTime={report.finalizedAt}>
          {formatInstant(report.finalizedAt, zone)}
        </time>
        . Later task changes do not alter this report.
      </span>
    </p>
  );
}

function PeriodNavigation({
  report,
  previous,
  next,
}: {
  report: Report;
  previous: string | null | "unknown";
  next: string | null;
}) {
  const previousHref =
    previous === "unknown"
      ? reportHref(previousInstant(report))
      : previous && reportHref(previous);
  return (
    <nav aria-label="Report periods" className="flex flex-wrap gap-2">
      {previousHref ? (
        <Link className={navLink} href={previousHref} prefetch={false}>
          <ChevronLeft aria-hidden size={16} /> Previous period
        </Link>
      ) : (
        <span className={inactiveLink} aria-disabled="true">
          <ChevronLeft aria-hidden size={16} /> Previous period
        </span>
      )}
      <Link
        className={navLink}
        href="/reports"
        prefetch={false}
        aria-current={report.status === "provisional" ? "page" : undefined}
      >
        Current period
      </Link>
      {next ? (
        <Link className={navLink} href={reportHref(next)} prefetch={false}>
          Next period <ChevronRight aria-hidden size={16} />
        </Link>
      ) : (
        <span className={inactiveLink} aria-disabled="true">
          Next period <ChevronRight aria-hidden size={16} />
        </span>
      )}
    </nav>
  );
}

function DueProgress({ report }: { report: Report }) {
  const { due, dueCompleted, dueOnTime, completionRate, onTimeRate } = report.metrics;
  return (
    <Card className="min-w-0 gap-3 p-5">
      <h2 className="text-lg font-semibold">Due-task progress</h2>
      {due ? (
        <>
          <p>
            {dueCompleted} of {due} {due === 1 ? "task" : "tasks"} due in this period{" "}
            {report.status === "final" ? "were" : "are"} completed, {dueOnTime} on time.
          </p>
          <div>
            <p className="supporting">Completed: {formatRate(completionRate)}</p>
            <progress
              className="dashboard-progress"
              aria-label="Due tasks completed"
              aria-valuetext={`${dueCompleted} of ${due} completed`}
              value={dueCompleted}
              max={due}
            />
          </div>
          <div>
            <p className="supporting">On time: {formatRate(onTimeRate)}</p>
            <progress
              className="dashboard-progress"
              aria-label="Due tasks completed on time"
              aria-valuetext={`${dueOnTime} of ${due} on time`}
              value={dueOnTime}
              max={due}
            />
          </div>
        </>
      ) : (
        <p>
          No tasks were due in this period, so the completion and on-time rates are N/A.
        </p>
      )}
      <p className="supporting">
        Covers tasks due in this period, except ones you removed unfinished.
      </p>
    </Card>
  );
}

function DailyActivity({ report }: { report: Report }) {
  const days = report.metrics.dailyActivity;
  const labels = days.map((day) => ({
    ...dayBucketLabel(day, report.reportingTimezone),
    key: day.startsAt,
    completed: day.completed,
  }));
  const live = report.status === "provisional" ? Date.parse(report.cutoff) : null;
  return (
    <Card className="min-w-0 gap-3 p-5">
      <h2 className="text-lg font-semibold" id="daily-activity">
        Daily completions
      </h2>
      {report.metrics.completedActivity ? (
        <ActivityChart
          bars={days.map((day) => ({
            key: day.startsAt,
            // Weekday names repeat in a period longer than a week.
            label:
              days.length > 7
                ? String(Number(day.date.slice(8)))
                : dayLabel(day.date, { weekday: "short" }),
            value: day.completed,
            current:
              live !== null &&
              Date.parse(day.startsAt) <= live &&
              live < Date.parse(day.endsAt),
          }))}
        />
      ) : (
        <p>No tasks were completed in this period.</p>
      )}
      {/* The chart's figures as text. */}
      <ol className="sr-only" aria-labelledby="daily-activity">
        {labels.map(({ key, label, completed }) => (
          <li key={key}>
            {label}: {completed} completed
          </li>
        ))}
      </ol>
      {labels.map(
        ({ key, label, note }) =>
          note && (
            <p key={key} className="supporting">
              {label} <span>({note})</span>
            </p>
          ),
      )}
    </Card>
  );
}

function SubjectName({ subject }: { subject: ReportSubject }) {
  return (
    <span className="min-w-0 break-words">
      {subjectLabel(subject)}
      {subject.kind === "unavailable" && (
        <span className="supporting"> (no longer available, name not recorded)</span>
      )}
    </span>
  );
}

function SubjectSections({ report }: { report: Report }) {
  const { subjectActivity, subjectDueProgress } = report.metrics;
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      <Card className="min-w-0 gap-3 p-5">
        <h2 className="text-lg font-semibold">Completions by subject</h2>
        {subjectActivity.length ? (
          <ul className="subject-progress-list" aria-label="Completions by subject">
            {subjectActivity.map((group) => (
              <li key={group.subject.id ?? "none"} className="subject-progress-label">
                <SubjectName subject={group.subject} />
                <span className="shrink-0">{group.completed} completed</span>
              </li>
            ))}
          </ul>
        ) : (
          <p>No completions to group by subject.</p>
        )}
        <p className="supporting">
          Grouped by each task&apos;s subject when it was completed.
        </p>
      </Card>
      <Card className="min-w-0 gap-3 p-5">
        <h2 className="text-lg font-semibold">Due-task progress by subject</h2>
        {subjectDueProgress.length ? (
          <ul className="subject-progress-list" aria-label="Due-task progress by subject">
            {subjectDueProgress.map((group) => (
              <li key={group.subject.id ?? "none"} className="grid min-w-0 gap-1">
                <SubjectName subject={group.subject} />
                <span className="supporting">
                  {group.completed} of {group.due} completed, {group.onTime} on time
                </span>
                <progress
                  className="dashboard-progress"
                  aria-label={`${subjectLabel(group.subject)} due tasks completed`}
                  aria-valuetext={`${group.completed} of ${group.due} completed`}
                  value={group.completed}
                  max={group.due}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p>No due tasks to group by subject.</p>
        )}
        <p className="supporting">
          Grouped by each task&apos;s subject when the period ended.
        </p>
      </Card>
    </div>
  );
}

function FinalizedHistory({ page }: { page: Extract<ReportPage, { kind: "report" }> }) {
  const { history, historyCursor, report } = page;
  return (
    <Card className="min-w-0 gap-3 p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <History aria-hidden size={18} /> Finalized reports
      </h2>
      {history === null ? (
        <p role="alert">The list of finalized reports is temporarily unavailable.</p>
      ) : history.length ? (
        <ul className="grid gap-2" aria-label="Finalized reports">
          {history.map((stored) => (
            <li key={stored.periodStart}>
              <Link
                className="underline underline-offset-4"
                href={reportHref(stored.periodStart)}
                prefetch={false}
                aria-current={
                  report.status === "final" && report.periodStart === stored.periodStart
                    ? "page"
                    : undefined
                }
              >
                {periodTitle(stored)}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p>No finalized reports yet.</p>
      )}
      {historyCursor && (
        <Link
          className="w-fit underline underline-offset-4"
          prefetch={false}
          href={`${report.status === "final" ? reportHref(report.periodStart) + "&" : "/reports?"}before=${encodeURIComponent(historyCursor)}`}
        >
          Older finalized reports
        </Link>
      )}
      <p className="supporting">
        A finished period appears here once you have opened it.
      </p>
    </Card>
  );
}

export function EmailDelivery({
  email,
  report,
}: {
  email: ReportEmailState;
  report: Report;
}) {
  const view =
    email.delivery && email.delivery !== "unavailable"
      ? deliveryStatusView(email.delivery, report.reportingTimezone)
      : null;
  return (
    <Card className="min-w-0 gap-2 p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Mail aria-hidden size={18} /> Email delivery
      </h2>
      <p className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{email.configured ? "Set up" : "Not configured"}</Badge>
        <span>
          Weekly emails:{" "}
          {email.enabled === null ? "status unavailable" : email.enabled ? "on" : "off"}
        </span>
      </p>
      <p>
        {email.configured
          ? email.enabled
            ? "A summary of each finished week is emailed on Monday at about 8 AM in your reporting timezone."
            : "Weekly emails are off, so no report emails are sent."
          : "Email delivery is not set up yet, so no report emails are sent. Your reports are available on this page."}
      </p>
      {report.status === "final" &&
        (email.delivery === "unavailable" ? (
          <p>This report&apos;s email status is temporarily unavailable.</p>
        ) : view ? (
          <p>
            <span className="font-medium">This report&apos;s email: {view.label}.</span>{" "}
            {view.detail}
          </p>
        ) : null)}
      <Link
        className="w-fit underline underline-offset-4"
        href="/settings"
        prefetch={false}
      >
        Manage email preferences
      </Link>
    </Card>
  );
}

export function ReportView({ page }: { page: Extract<ReportPage, { kind: "report" }> }) {
  const { report } = page;
  const irregular = irregularPeriodNote(report);
  return (
    <div className="grid min-w-0 gap-4">
      <Card className="min-w-0 gap-3 p-5">
        <h2 className="text-xl font-semibold">{periodTitle(report)}</h2>
        <ReportStatus report={report} />
        {irregular && <p>{irregular}</p>}
        <p className="supporting">
          Times use your reporting timezone, {report.reportingTimezone}.
        </p>
        <PeriodNavigation report={report} previous={page.previous} next={page.next} />
        {page.previous === null && (
          <p className="supporting">
            This is the first period since your account was created.
          </p>
        )}
      </Card>
      <ReportSummary report={report} label="Report summary" />
      <DueProgress report={report} />
      <DailyActivity report={report} />
      <SubjectSections report={report} />
      <FinalizedHistory page={page} />
      {/* Weekly emails are closed during the beta, so this shows only to
          students who opted in earlier or have a delivery to look up. */}
      {(page.email.enabled ||
        (page.email.delivery && page.email.delivery !== "unavailable")) && (
        <EmailDelivery email={page.email} report={report} />
      )}
    </div>
  );
}
