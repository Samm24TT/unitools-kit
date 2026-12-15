import { redirect } from "next/navigation";
import Link from "next/link";
import { ApplicationShell } from "@/components/layout/application-shell";
import { PageHeading } from "@/components/layout/presentation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { verifiedUserId } from "@/lib/auth";
import { loadTaskData } from "@/lib/task-data";
import { localMinute, taskSummary } from "@/lib/tasks";
import { signOut } from "./actions";

export const dynamic = "force-dynamic";

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ signout?: string }>;
}) {
  if (!(await verifiedUserId())) redirect("/login");
  const data = await loadTaskData().catch(() => null);
  const summary = data && taskSummary(data.tasks, data.timezone);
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
      {summary && data ? (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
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
                      {localMinute(new Date(task.due_at!), data.timezone).replace(
                        "T",
                        " ",
                      )}{" "}
                      ({data.timezone})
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
        </>
      ) : (
        <Card className="gap-2 p-5">
          <p role="alert">Task statistics are temporarily unavailable.</p>
          <Link className="w-fit underline" href="/dashboard" prefetch={false}>
            Retry
          </Link>
        </Card>
      )}
      <p className="text-muted-foreground">
        Planner and weekly reports are still in development.
      </p>
    </ApplicationShell>
  );
}
