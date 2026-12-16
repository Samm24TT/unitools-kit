import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ApplicationShell } from "@/components/layout/application-shell";
import { PageHeading } from "@/components/layout/presentation";
import { Button } from "@/components/ui/button";
import { verifiedUserId } from "@/lib/auth";
import { addDays, firstWeek, lastWeek, localDate, placeWeek } from "@/lib/planner";
import { loadPlannerData } from "@/lib/task-data";
import { signOut } from "../dashboard/actions";
import { PlannerWorkspace } from "./workspace";

export const dynamic = "force-dynamic";

async function PlannerData({ week }: { week: string | undefined }) {
  const data = await loadPlannerData(week).catch(() => null);
  if (!data)
    return (
      <div className="grid gap-2">
        <p role="alert">The planner is temporarily unavailable.</p>
        <Link className="w-fit underline" href="/planner" prefetch={false}>
          Retry
        </Link>
      </div>
    );
  const previous = addDays(data.week.monday, -7);
  const next = addDays(data.week.monday, 7);
  return (
    <PlannerWorkspace
      timezone={data.timezone}
      monday={data.week.monday}
      isCurrentWeek={data.week.monday === data.week.current}
      rejected={data.week.rejected}
      previous={previous >= firstWeek ? previous : null}
      next={next <= lastWeek ? next : null}
      today={localDate(new Date(), data.timezone)}
      days={placeWeek(data.days, data.events, data.deadlines)}
      subjects={data.subjects}
    />
  );
}

export default async function Planner({
  searchParams,
}: {
  searchParams: Promise<{ week?: string | string[] }>;
}) {
  // Identity is verified before any output streams, so anonymous requests
  // receive an HTTP redirect rather than a rendered shell.
  if (!(await verifiedUserId())) redirect("/login");
  const requested = (await searchParams).week;
  const week = typeof requested === "string" ? requested : undefined;
  return (
    <ApplicationShell
      activeId="planner"
      mode="authenticated"
      accountAction={
        <form action={signOut}>
          <Button variant="outline" className="min-h-11">
            Sign out
          </Button>
        </form>
      }
    >
      <PageHeading
        title="Planner"
        description="Plan classes, study sessions and deadlines week by week."
      />
      <Suspense key={week ?? "current"} fallback={<p role="status">Loading planner…</p>}>
        <PlannerData week={week} />
      </Suspense>
    </ApplicationShell>
  );
}
