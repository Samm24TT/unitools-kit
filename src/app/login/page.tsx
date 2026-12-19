import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { verifiedUserId } from "@/lib/auth";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await verifiedUserId()) redirect("/dashboard");
  return (
    <AuthShell
      title="Sign in"
      description="Access is by invitation. Use the email address associated with your account."
    >
      <LoginForm />
    </AuthShell>
  );
}
