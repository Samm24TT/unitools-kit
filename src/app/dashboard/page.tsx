import { redirect } from "next/navigation";
import Link from "next/link";
import { Suspense } from "react";
import { ApplicationShell } from "@/components/layout/application-shell";
import { PageHeading } from "@/components/layout/presentation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { verifiedUserId } from "@/lib/auth";
import { loadCurrentReport } from "@/lib/report-data";
import { periodTitle } from "@/lib/reports";
import { loadTaskData } from "@/lib/task-data";
import { subjectStatistics } from "@/lib/subjects";
import { localMinute, taskSummary } from "@/lib/tasks";
import { ReportStatus, ReportSummary } from "../reports/report-view";
import { SubjectProgress } from "../subjects/workspace";
import { signOut } from "./actions";

export const dynamic = "force-dynamic";

// Weekly figures come from the same report function and period as the reports
// page, so the dashboard and the current report always agree.
async function WeeklyProgress() {
  const report = await loadCurrentReport().catch(() => null);
  return (
    <Card className="gap-3 p-5">
      <h2 className="text-lg font-semibold">This reporting period</h2>
      {report ? (
        <>
          <p>{periodTitle(report)}</p>
          <ReportStatus report={report} />
          <ReportSummary report={report} label="This reporting period" />
          <Link className="w-fit underline" href="/reports">
            View report
          </Link>
        </>
      ) : (
        <>
          <p role="alert">Weekly progress is temporarily unavailable.</p>
          <Link className="w-fit underline" href="/dashboard" prefetch={false}>
            Retry
          </Link>
        </>
      )}
    </Card>
  );
}

async function DashboardStatistics() {
  const data = await loadTaskData(true).catch(() => null);
  const summary = data && taskSummary(data.tasks, data.timezone);
  return summary && data ? (
    <>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Task statistics">
        {Object.entries({
          "Active tasks": summary.active,
          "In progress": summary.inProgress,
          Completed: summary.completed,
          Overdue: summary.overdue,
        }).map(([label, value]) => (
          <Card key={label} className="gap-1 p-4">
            <dt>{label}</dt>
            <dd
              className={
                label === "Overdue" && value
                  ? "text-xl font-semibold text-destructive"
                  : "text-xl font-semibold"
              }
            >
              {value}
            </dd>
          </Card>
        ))}
      </dl>
      <Card className="gap-2 p-5">
        <h2 className="text-lg font-semibold">Upcoming deadlines</h2>
        {summary.upcoming.length ? (
          <ul className="grid gap-2">
            {summary.upcoming.map((task) => (
              <li key={task.id} className="break-words">
                {task.title}{" "}
                <time className="text-muted-foreground" dateTime={task.due_at!}>
                  {localMinute(new Date(task.due_at!), data.timezone).replace("T", " ")} (
                  {data.timezone})
                </time>
              </li>
            ))}
          </ul>
        ) : (
          <p>No upcoming deadlines in the next seven calendar days.</p>
        )}
        <Link className="w-fit underline" href="/tasks">
          Manage tasks
        </Link>
      </Card>
      <Card className="gap-3 p-5">
        <h2 className="text-lg font-semibold">Subject progress</h2>
        {data.subjects.length ? (
          <ul className="subject-progress-list" aria-label="Subject progress">
            {subjectStatistics(data.subjects, data.tasks).map((subject) => (
              <li key={subject.id} className="grid gap-1">
                <SubjectProgress subject={subject} />
                <p className="text-sm text-muted-foreground">
                  {subject.open} open, {subject.completed} completed
                  {" · "}
                  <Link className="underline" href={`/tasks?subject=${subject.id}`}>
                    View tasks<span className="sr-only"> for {subject.name}</span>
                  </Link>
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p>No subjects yet.</p>
        )}
        <Link className="w-fit underline" href="/subjects">
          Manage subjects
        </Link>
      </Card>
    </>
  ) : (
    <Card className="gap-2 p-5">
      <p role="alert">Task statistics are temporarily unavailable.</p>
      <Link className="w-fit underline" href="/dashboard" prefetch={false}>
        Retry
      </Link>
    </Card>
  );
}

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ signout?: string }>;
}) {
  if (!(await verifiedUserId())) redirect("/login");
  return (
    <ApplicationShell
      activeId="overview"
      mode="authenticated"
      accountAction={
        <form action={signOut}>
          <Button variant="outline" className="min-h-11">
            Sign out
          </Button>
        </form>
      }
    >
      <PageHeading title="Dashboard" description="Your UniTools Kit workspace." />
      {(await searchParams).signout === "failed" && (
        <p role="alert">Sign-out failed. Please try again.</p>
      )}
      <Suspense fallback={<p role="status">Loading task statistics…</p>}>
        <DashboardStatistics />
      </Suspense>
      <Suspense fallback={<p role="status">Loading weekly progress…</p>}>
        <WeeklyProgress />
      </Suspense>
    </ApplicationShell>
  );
}
