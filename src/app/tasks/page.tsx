import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ApplicationShell } from "@/components/layout/application-shell";
import { PageHeading } from "@/components/layout/presentation";
import { Button } from "@/components/ui/button";
import { verifiedUserId } from "@/lib/auth";
import { loadTaskData } from "@/lib/task-data";
import { signOut } from "../dashboard/actions";
import { TaskWorkspace } from "./workspace";

export const dynamic = "force-dynamic";

async function TaskData() {
  const data = await loadTaskData(true).catch(() => null);
  return data ? (
    <TaskWorkspace {...data} />
  ) : (
    <div className="grid gap-2">
      <p role="alert">Tasks are temporarily unavailable.</p>
      <Link className="w-fit underline" href="/tasks" prefetch={false}>
        Retry
      </Link>
    </div>
  );
}

export default async function Tasks() {
  // Identity is verified before any output streams, so anonymous requests
  // receive an HTTP redirect rather than a rendered shell.
  if (!(await verifiedUserId())) redirect("/login");
  return (
    <ApplicationShell
      activeId="tasks"
      mode="authenticated"
      accountAction={
        <form action={signOut}>
          <Button variant="outline" className="min-h-11">
            Sign out
          </Button>
        </form>
      }
    >
      <PageHeading title="Tasks" description="Manage your coursework and deadlines." />
      <Suspense fallback={<p role="status">Loading tasks…</p>}>
        <TaskData />
      </Suspense>
    </ApplicationShell>
  );
}
