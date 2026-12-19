import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell, authLink } from "@/components/auth/auth-shell";
import { parseEmailLink } from "@/lib/auth-input";
import { ConfirmForm } from "./confirm-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Continue",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * The page an emailed invitation or recovery link opens. Rendering it uses no
 * token: mail scanners and previews follow links with GET, so only submitting
 * a password, a POST, verifies the link and saves it. No sign-in is needed.
 */
export default async function ConfirmPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const link = parseEmailLink(params.type, params.token_hash);
  if (!link)
    return (
      <AuthShell
        title="This link cannot be used"
        description="It is incomplete, expired or has already been used."
      >
        <p>
          <Link href="/forgot-password" className={authLink}>
            Request a new password reset link
          </Link>
        </p>
        <p>
          <Link href="/login" className={authLink}>
            Back to sign in
          </Link>
        </p>
      </AuthShell>
    );
  const invite = link.type === "invite";
  return (
    <AuthShell
      title={invite ? "Accept your invitation" : "Reset your password"}
      description={
        invite
          ? "Choose a password for your account. You will use it to sign in."
          : "Choose a new password for your account."
      }
    >
      <ConfirmForm type={link.type} tokenHash={link.tokenHash} />
    </AuthShell>
  );
}
