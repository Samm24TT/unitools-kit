"use client";
import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { signIn } from "./actions";

const field =
  "h-11 min-w-0 w-full rounded-md border border-input bg-background px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, {});
  const [visible, setVisible] = useState(false);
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
          className={field}
          aria-invalid={!!state.fields?.email}
          aria-describedby={state.fields?.email ? "email-error" : undefined}
        />
        {state.fields?.email && (
          <p id="email-error" role="alert" className="text-destructive">
            {state.fields.email}
          </p>
        )}
      </div>
      <div className="grid gap-1.5">
        <label htmlFor="password">Password</label>
        <div className="flex gap-2">
          <input
            id="password"
            name="password"
            type={visible ? "text" : "password"}
            autoComplete="current-password"
            required
            className={field}
            aria-invalid={!!state.fields?.password}
            aria-describedby={state.fields?.password ? "password-error" : undefined}
          />
          <Button
            type="button"
            variant="outline"
            className="size-11"
            aria-label={visible ? "Hide password" : "Show password"}
            aria-controls="password"
            onClick={() => setVisible(!visible)}
          >
            {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          </Button>
        </div>
        {state.fields?.password && (
          <p id="password-error" role="alert" className="text-destructive">
            {state.fields.password}
          </p>
        )}
      </div>
      {state.error && (
        <p role="alert" className="text-destructive">
          {state.error}
        </p>
      )}
      <p>
        <Link href="/forgot-password" className="underline underline-offset-4">
          Forgot password?
        </Link>
      </p>
      <Button type="submit" className="h-11" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
      <span className="sr-only" role="status">
        {pending ? "Signing in" : ""}
      </span>
    </form>
  );
}
