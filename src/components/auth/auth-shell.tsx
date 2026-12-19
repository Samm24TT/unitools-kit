import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "@/components/brand/brand";
import { Card } from "@/components/ui/card";
import { ThemeSelector } from "@/components/theme/theme-selector";

/** The page frame shared by sign-in, password recovery and invitation pages. */
export function AuthShell({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-md content-center gap-4 px-4 py-6">
      <div className="flex items-center justify-between gap-2">
        <Link href="/" prefetch={false} className="rounded-sm text-lg">
          <Brand />
        </Link>
        <ThemeSelector />
      </div>
      <Card className="gap-4 p-5">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold">{title}</h1>
          {description && <p className="text-muted-foreground">{description}</p>}
        </div>
        {children}
      </Card>
      <Link
        href="/privacy"
        prefetch={false}
        className="flex min-h-11 w-fit items-center justify-self-center text-muted-foreground underline underline-offset-4"
      >
        Privacy
      </Link>
    </main>
  );
}

export const authField =
  "h-11 min-w-0 w-full rounded-md border border-input bg-background px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
export const authLink = "underline underline-offset-4";
