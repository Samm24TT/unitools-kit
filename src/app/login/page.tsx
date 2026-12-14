import { redirect } from "next/navigation";
import { Card } from "@/components/ui/card";
import { ThemeSelector } from "@/components/theme/theme-selector";
import { verifiedUserId } from "@/lib/auth";
import { product } from "@/lib/product";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await verifiedUserId()) redirect("/dashboard");
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-md content-center gap-4 px-4 py-6">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">{product.name}</span>
        <ThemeSelector />
      </div>
      <Card className="gap-4 p-5">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold">Sign in</h1>
          <p className="text-muted-foreground">
            Access is by invitation. Use the email address associated with your account.
          </p>
        </div>
        <LoginForm />
      </Card>
    </main>
  );
}
