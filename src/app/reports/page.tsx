import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ApplicationShell } from "@/components/layout/application-shell";
import { PageHeading } from "@/components/layout/presentation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { verifiedUserId } from "@/lib/auth";
import { loadReportPage } from "@/lib/report-data";
import { requestedInstant } from "@/lib/reports";
import { signOut } from "../dashboard/actions";
import { ReportView } from "./report-view";

export const dynamic = "force-dynamic";

function Unavailable({ message }: { message: string }) {
  return (
    <Card className="gap-2 p-5">
      <p role="alert">{message}</p>
      <Link className="w-fit underline" href="/reports" prefetch={false}>
        Go to the current report
      </Link>
    </Card>
  );
}

async function ReportData({
  period,
  before,
}: {
  period: string | undefined;
  before: string | undefined;
}) {
  const page = await loadReportPage(period, before).catch(() => null);
  if (!page)
    return (
      <Card className="gap-2 p-5">
        <p role="alert">This report is temporarily unavailable.</p>
        <Link
          className="w-fit underline"
          href={period ? `/reports?period=${encodeURIComponent(period)}` : "/reports"}
          prefetch={false}
        >
          Retry
        </Link>
      </Card>
    );
  if (page.kind === "unavailable")
    return (
      <Unavailable message="No report exists for that period. Reports cover the periods from your account's creation up to now." />
    );
  return <ReportView page={page} />;
}

export default async function Reports({
  searchParams,
}: {
  searchParams: Promise<{ period?: string | string[]; before?: string | string[] }>;
}) {
  // Identity is verified before any output streams, so anonymous requests
  // receive an HTTP redirect rather than a rendered shell.
  if (!(await verifiedUserId())) redirect("/login");
  const params = await searchParams;
  const period = requestedInstant(params.period);
  const before = requestedInstant(params.before);
  return (
    <ApplicationShell
      activeId="reports"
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
        title="Reports"
        description="Review your completions and deadlines period by period."
      />
      {period === null || before === null ? (
        <Unavailable message="That report link is not valid." />
      ) : (
        <Suspense
          key={`${period ?? "current"}|${before ?? ""}`}
          fallback={<p role="status">Loading report…</p>}
        >
          <ReportData period={period} before={before} />
        </Suspense>
      )}
    </ApplicationShell>
  );
}
