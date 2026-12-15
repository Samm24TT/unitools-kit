import Link from "next/link";
import { redirect } from "next/navigation";
import { ApplicationShell } from "@/components/layout/application-shell";
import { PageHeading } from "@/components/layout/presentation";
import { Button } from "@/components/ui/button";
import { verifiedUserId } from "@/lib/auth";
import { loadTaskData } from "@/lib/task-data";
import { signOut } from "../dashboard/actions";
import { TaskWorkspace } from "./workspace";

export const dynamic = "force-dynamic";

export default async function Tasks() {
  if (!(await verifiedUserId())) redirect("/login");
  const data = await loadTaskData(true).catch(() => null);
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
      {data ? (
        <TaskWorkspace {...data} />
      ) : (
        <div>
          <p role="alert">Tasks are temporarily unavailable.</p>
          <Link className="underline" href="/tasks" prefetch={false}>
            Retry
          </Link>
        </div>
      )}
    </ApplicationShell>
  );
}
