import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell, authLink } from "@/components/auth/auth-shell";
import { verifiedSession } from "@/lib/auth";
import { passwordSetupArmed } from "@/lib/password-setup";
import { SetPasswordForm } from "./set-password-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Choose a password",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function SetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Identity is verified before any output streams.
  const session = await verifiedSession();
  if (!session) redirect("/login");
  const { updated } = await searchParams;
  if (updated === "1")
    return (
      <AuthShell title="Password saved">
        <p role="status">
          Your password was saved and your other sessions were signed out. You are signed
          in.
        </p>
        <p>
          <Link href="/dashboard" className={authLink}>
            Go to your dashboard
          </Link>
        </p>
      </AuthShell>
    );
  if (!session.sessionId || !(await passwordSetupArmed(session.sessionId)))
    return (
      <AuthShell
        title="Open your emailed link"
        description="You can choose a password only right after opening the link we emailed you. It may have expired."
      >
        <p>
          <Link href="/forgot-password" className={authLink}>
            Request a new password reset link
          </Link>
        </p>
        <p>
          <Link href="/dashboard" className={authLink}>
            Go to your dashboard
          </Link>
        </p>
      </AuthShell>
    );
  return (
    <AuthShell
      title="Choose a password"
      description="Choose a password for your account. You will use it to sign in."
    >
      <SetPasswordForm email={session.email} />
    </AuthShell>
  );
}
