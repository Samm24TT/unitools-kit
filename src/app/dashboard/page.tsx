import { redirect } from "next/navigation";
import { ApplicationShell } from "@/components/layout/application-shell";
import { PageHeading } from "@/components/layout/presentation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { verifiedUserId } from "@/lib/auth";
import { signOut } from "./actions";

export const dynamic = "force-dynamic";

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
      <Card className="gap-2 p-5">
        <h2 className="text-lg font-semibold">Nothing to show yet</h2>
        <p className="text-muted-foreground">
          Tasks, planning, and reports are still in development.
        </p>
      </Card>
    </ApplicationShell>
  );
}
