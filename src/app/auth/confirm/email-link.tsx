"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthShell, authLink } from "@/components/auth/auth-shell";
import { parseEmailLink, tokenFromFragment, type EmailLinkType } from "@/lib/auth-input";
import { ConfirmForm } from "./confirm-form";

export function UnusableLink() {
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
}

/**
 * Reads the one-time token from the URL fragment. Browsers never send a
 * fragment, so the token stays out of request URLs and hosting logs. It leaves
 * the page only in the body of the form the student submits.
 */
export function EmailLink({ type }: { type: EmailLinkType }) {
  // Null until the browser takes over, because the server cannot see it.
  const [fragment, setFragment] = useState<string | null>(null);
  useEffect(() => {
    // Read on arrival and when another link is opened in this tab, and at no
    // other time: after a save, Next.js can put back the first link's address,
    // and following that would replace the result with a stale form.
    const read = () => setFragment(window.location.hash);
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const link =
    fragment === null ? null : parseEmailLink(type, tokenFromFragment(fragment));
  if (fragment !== null && !link) return <UnusableLink />;
  const invite = type === "invite";
  return (
    <AuthShell
      title={invite ? "Accept your invitation" : "Reset your password"}
      description={
        invite
          ? "Choose a password for your account. You will use it to sign in."
          : "Choose a new password for your account."
      }
    >
      {link ? (
        <ConfirmForm key={link.tokenHash} type={link.type} tokenHash={link.tokenHash} />
      ) : (
        <>
          <p role="status">Opening your link…</p>
          <noscript>Turn on JavaScript to use this link.</noscript>
        </>
      )}
    </AuthShell>
  );
}
