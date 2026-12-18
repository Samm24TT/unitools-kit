"use client";
import Link from "next/link";
import { useActionState } from "react";
import { authLink } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import type { EmailLinkType } from "@/lib/auth-input";
import { confirmEmailLink } from "./actions";

export function ConfirmForm({
  type,
  tokenHash,
}: {
  type: EmailLinkType;
  tokenHash: string;
}) {
  const [state, action, pending] = useActionState(confirmEmailLink, {});
  return (
    <form action={action} className="grid gap-4" aria-busy={pending}>
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="token_hash" value={tokenHash} />
      {state.error && (
        <div className="grid gap-2">
          <p role="alert" className="text-destructive">
            {state.error}
          </p>
          <p>
            {type === "invite" ? (
              "Ask for a new invitation, or try to sign in if you have already chosen a password."
            ) : (
              <Link href="/forgot-password" className={authLink}>
                Request a new password reset link
              </Link>
            )}
          </p>
        </div>
      )}
      <Button type="submit" className="h-11" disabled={pending}>
        {pending ? "Checking…" : "Continue"}
      </Button>
      <span className="sr-only" role="status">
        {pending ? "Checking your link" : ""}
      </span>
      <p>
        <Link href="/login" className={authLink}>
          Back to sign in
        </Link>
      </p>
    </form>
  );
}
