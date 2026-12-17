import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { ThemeSelector } from "@/components/theme/theme-selector";
import { isUnsubscribeToken } from "@/lib/email-sender/unsubscribe";
import { product } from "@/lib/product";
import { UnsubscribeForm } from "./unsubscribe-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Unsubscribe",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * The page an emailed unsubscribe link opens. Opening it changes nothing,
 * because link scanners and previews follow links with GET; only the button,
 * which submits a POST, unsubscribes. No sign-in is needed.
 */
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await searchParams;
  const valid = isUnsubscribeToken(token);
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-md content-center gap-4 px-4 py-6">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">{product.name}</span>
        <ThemeSelector />
      </div>
      <Card className="gap-4 p-5">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold">
            Unsubscribe from weekly report emails
          </h1>
          <p className="text-muted-foreground">
            {valid
              ? "Weekly report emails will stop for the account this link was sent to. Your reports stay available in the app."
              : "This unsubscribe link is not valid."}
          </p>
        </div>
        {valid && <UnsubscribeForm token={token} />}
        <p>
          <Link href="/settings" className="underline underline-offset-4">
            Manage email preferences in Settings
          </Link>
        </p>
      </Card>
    </main>
  );
}
