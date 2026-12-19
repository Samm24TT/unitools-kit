import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ApplicationShell } from "@/components/layout/application-shell";
import { PageHeading } from "@/components/layout/presentation";
import { LoadingBlocks } from "@/components/layout/skeleton";
import { verifiedUserId } from "@/lib/auth";
import { privatePage } from "@/lib/metadata";
import { loadTaskData } from "@/lib/task-data";
import { uuidPattern } from "@/lib/tasks";
import { TaskWorkspace } from "./workspace";

export const dynamic = "force-dynamic";
export const metadata = privatePage("Tasks");

const Heading = () => (
  <PageHeading title="Tasks" description="Your coursework and deadlines." />
);

async function TaskData({ subject }: { subject: string }) {
  const data = await loadTaskData(true).catch(() => null);
  // Only an owned subject or "none" preselects the filter; anything else is ignored.
  const initialSubject =
    subject === "none" || data?.subjects.some(({ id }) => id === subject) ? subject : "";
  return data ? (
    <TaskWorkspace
      key={initialSubject}
      {...data}
      now={new Date().toISOString()}
      initialSubject={initialSubject}
    />
  ) : (
    <>
      <Heading />
      <div className="grid gap-2">
        <p role="alert">Tasks are temporarily unavailable.</p>
        <Link className="w-fit underline" href="/tasks" prefetch={false}>
          Retry
        </Link>
      </div>
    </>
  );
}

export default async function Tasks({
  searchParams,
}: {
  searchParams: Promise<{ subject?: string | string[] }>;
}) {
  // Identity is verified before any output streams, so anonymous requests
  // receive an HTTP redirect rather than a rendered shell.
  if (!(await verifiedUserId())) redirect("/login");
  const requested = (await searchParams).subject;
  const subject =
    typeof requested === "string" && (requested === "none" || uuidPattern.test(requested))
      ? requested
      : "";
  return (
    <ApplicationShell activeId="tasks" mode="authenticated">
      <Suspense
        fallback={
          <>
            <Heading />
            <LoadingBlocks label="Loading tasks…" />
          </>
        }
      >
        <TaskData subject={subject} />
      </Suspense>
    </ApplicationShell>
  );
}
