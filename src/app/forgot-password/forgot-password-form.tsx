"use client";
import Link from "next/link";
import { useActionState } from "react";
import { authField, authLink } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { requestPasswordReset } from "./actions";

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState(requestPasswordReset, {});
  if (state.sent)
    return (
      <div className="grid gap-4">
        <p role="status">
          If an account exists for that email address, a reset link is on its way. It can
          take a few minutes, so check your spam folder, and wait a minute before asking
          again.
        </p>
        <p>
          <Link href="/login" className={authLink}>
            Back to sign in
          </Link>
        </p>
      </div>
    );
  return (
    <form action={action} noValidate className="grid gap-4" aria-busy={pending}>
      <div className="grid gap-1.5">
        <label htmlFor="email">Email</label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          className={authField}
          aria-invalid={!!state.fields?.email}
          aria-describedby={state.fields?.email ? "email-error" : undefined}
        />
        {state.fields?.email && (
          <p id="email-error" role="alert" className="text-destructive">
            {state.fields.email}
          </p>
        )}
      </div>
      {state.error && (
        <p role="alert" className="text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" className="h-11" disabled={pending}>
        {pending ? "Sending…" : "Send reset link"}
      </Button>
      <span className="sr-only" role="status">
        {pending ? "Sending reset link" : ""}
      </span>
      <p>
        <Link href="/login" className={authLink}>
          Back to sign in
        </Link>
      </p>
    </form>
  );
}
