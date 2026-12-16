import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ApplicationShell } from "@/components/layout/application-shell";
import { PageHeading } from "@/components/layout/presentation";
import { Button } from "@/components/ui/button";
import { verifiedUserId } from "@/lib/auth";
import { subjectStatistics } from "@/lib/subjects";
import { loadTaskData } from "@/lib/task-data";
import { signOut } from "../dashboard/actions";
import { SubjectWorkspace } from "./workspace";

export const dynamic = "force-dynamic";

async function SubjectData() {
  const data = await loadTaskData(true).catch(() => null);
  return data ? (
    <SubjectWorkspace subjects={subjectStatistics(data.subjects, data.tasks)} />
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
    <ApplicationShell
      activeId="subjects"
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
        title="Subjects"
        description="Organize your coursework and track progress by subject."
      />
      <Suspense fallback={<p role="status">Loading subjects…</p>}>
        <SubjectData />
      </Suspense>
    </ApplicationShell>
  );
}
