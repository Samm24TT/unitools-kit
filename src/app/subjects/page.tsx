import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ApplicationShell } from "@/components/layout/application-shell";
import { PageHeading } from "@/components/layout/presentation";
import { LoadingBlocks } from "@/components/layout/skeleton";
import { verifiedUserId } from "@/lib/auth";
import { privatePage } from "@/lib/metadata";
import { subjectStatistics } from "@/lib/subjects";
import { loadSubjectEventCounts, loadTaskData } from "@/lib/task-data";
import { SubjectWorkspace } from "./workspace";

export const dynamic = "force-dynamic";
export const metadata = privatePage("Subjects");

async function SubjectData() {
  const [data, eventCounts] = await Promise.all([
    loadTaskData(true).catch(() => null),
    loadSubjectEventCounts().catch(() => null),
  ]);
  return data ? (
    <SubjectWorkspace
      subjects={subjectStatistics(data.subjects, data.tasks)}
      eventCounts={eventCounts}
    />
  ) : (
    <div className="grid gap-2">
      <p role="alert">Subjects are temporarily unavailable.</p>
      <Link className="w-fit underline" href="/subjects" prefetch={false}>
        Retry
      </Link>
    </div>
  );
}

export default async function Subjects() {
  // Identity is verified before any output streams, so anonymous requests
  // receive an HTTP redirect rather than a rendered shell.
  if (!(await verifiedUserId())) redirect("/login");
  return (
    <ApplicationShell activeId="subjects" mode="authenticated">
      <PageHeading
        title="Subjects"
        description="Organize your coursework and track progress by subject."
      />
      <Suspense fallback={<LoadingBlocks label="Loading subjects…" />}>
        <SubjectData />
      </Suspense>
    </ApplicationShell>
  );
}
