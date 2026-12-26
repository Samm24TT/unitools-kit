import { redirect } from "next/navigation";
import Link from "next/link";
import { Suspense } from "react";
import { ApplicationShell } from "@/components/layout/application-shell";
import { PageHeading } from "@/components/layout/presentation";
import { LoadingBlocks } from "@/components/layout/skeleton";
import { Card } from "@/components/ui/card";
import { Statistic } from "@/features/dashboard/statistic";
import { verifiedUserId } from "@/lib/auth";
import { privatePage } from "@/lib/metadata";
import { loadCurrentReport } from "@/lib/report-data";
import { periodTitle, reportSummary } from "@/lib/reports";
import { loadTaskData, loadTodayEvents } from "@/lib/task-data";
import { subjectStatistics, type SubjectStatistics } from "@/lib/subjects";
import { SubjectProgress } from "../subjects/workspace";
import { DayHeading } from "./day-heading";
import { DueTasks } from "./due-tasks";
import { TodaySchedule } from "./today-schedule";

export const dynamic = "force-dynamic";
export const metadata = privatePage("Dashboard");

// Until the workspace timezone is known there is no date to show. The blank
// line keeps the page from moving when it arrives.
const Heading = () => <PageHeading title="Dashboard" description={"\u00a0"} />;

// Weekly figures come from the same report function and period as the reports
// page, so the dashboard and the current report always agree. They follow the
// reporting week, unlike the rolling seven days of the deadline lists.
async function WeeklyProgress() {
  const report = await loadCurrentReport().catch(() => null);
  if (!report)
    return (
      <Card className="gap-2 p-4">
        <p role="alert">Weekly progress is temporarily unavailable.</p>
        <Link className="w-fit underline" href="/dashboard" prefetch={false}>
          Retry
        </Link>
      </Card>
    );
  const { due, dueCompleted } = report.metrics;
  const details: Record<string, string> = {
    "Tasks completed": "So far, with or without a deadline",
    "Completion rate": due
      ? `${dueCompleted} of ${due} tasks due in this period`
      : "Nothing due in this period",
  };
  return (
    <section aria-labelledby="weekly-progress" className="grid gap-2">
      <h2 id="weekly-progress" className="text-lg font-semibold">
        {periodTitle(report)}
      </h2>
      <dl className="grid grid-cols-2 gap-3" aria-label="This reporting period">
        {reportSummary(report)
          .filter(({ label }) => label in details)
          .map(({ label, value }) => (
            <Statistic key={label} label={label} value={value} detail={details[label]} />
          ))}
      </dl>
      <Link className="flex min-h-11 w-fit items-center underline" href="/reports">
        View report
      </Link>
    </section>
  );
}

function Subjects({ subjects }: { subjects: SubjectStatistics[] }) {
  return (
    <Card className="gap-3 p-4">
      <h2 className="text-lg font-semibold">Subject progress</h2>
      {subjects.length ? (
        <ul className="subject-progress-list" aria-label="Subject progress">
          {subjects.map((subject) => (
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
        <p className="text-muted-foreground">
          No subjects yet. Subjects group your tasks by course.
        </p>
      )}
      <Link className="flex min-h-11 w-fit items-center underline" href="/subjects">
        Manage subjects
      </Link>
    </Card>
  );
}

async function DashboardData() {
  const rendered = new Date();
  const now = rendered.toISOString();
  // Tasks and the planner load side by side, and either can fail alone.
  const [data, today] = await Promise.all([
    loadTaskData(true).catch(() => null),
    loadTodayEvents(rendered).catch(() => null),
  ]);
  const weekly = (
    <Suspense fallback={<LoadingBlocks label="Loading weekly progress…" rows={1} />}>
      <WeeklyProgress />
    </Suspense>
  );
  return data ? (
    <DueTasks
      {...data}
      now={now}
      schedule={<TodaySchedule today={today} subjects={data.subjects} now={now} />}
      // Unknown when the planner could not be read, so the list stays hidden.
      progress={
        today && {
          subject: data.subjects.length > 0,
          task: data.tasks.length > 0,
          event: today.hasAnyEvent,
        }
      }
    >
      {weekly}
      <Subjects subjects={subjectStatistics(data.subjects, data.tasks)} />
    </DueTasks>
  ) : (
    <>
      {today ? <DayHeading now={now} timezone={today.timezone} /> : <Heading />}
      <TodaySchedule today={today} now={now} />
      <div className="grid gap-4">
        <Card className="gap-2 p-4">
          <p role="alert">Your tasks are temporarily unavailable.</p>
          <Link className="w-fit underline" href="/dashboard" prefetch={false}>
            Retry
          </Link>
        </Card>
        {weekly}
      </div>
    </>
  );
}

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ signout?: string }>;
}) {
  if (!(await verifiedUserId())) redirect("/login");
  return (
    <ApplicationShell activeId="overview" mode="authenticated">
      {(await searchParams).signout === "failed" && (
        <p role="alert" className="mb-3">
          Sign-out failed. Please try again.
        </p>
      )}
      <Suspense
        fallback={
          <>
            <Heading />
            <LoadingBlocks label="Loading your tasks…" />
          </>
        }
      >
        <DashboardData />
      </Suspense>
    </ApplicationShell>
  );
}
