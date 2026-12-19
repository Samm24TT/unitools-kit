import { Mail, MessageSquare, Palette, UserRound } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ApplicationShell } from "@/components/layout/application-shell";
import { PageHeading } from "@/components/layout/presentation";
import { LoadingBlocks } from "@/components/layout/skeleton";
import { ThemeOptions } from "@/components/theme/theme-selector";
import { Card } from "@/components/ui/card";
import { verifiedUserId } from "@/lib/auth";
import { privatePage } from "@/lib/metadata";
import { deletionHref, feedbackHref, product } from "@/lib/product";
import { formatInstant } from "@/lib/reports";
import { loadSettings } from "@/lib/settings-data";
import { EmailPreference } from "./email-preference";

export const dynamic = "force-dynamic";
export const metadata = privatePage("Settings");

const settingsLink = "inline-flex min-h-11 items-center underline underline-offset-4";

async function SettingsData() {
  const settings = await loadSettings().catch(() => null);
  if (!settings)
    return (
      <Card className="gap-2 p-5">
        <p role="alert">Settings are temporarily unavailable.</p>
        <Link className="w-fit underline" href="/settings" prefetch={false}>
          Retry
        </Link>
      </Card>
    );
  const zone = settings.reportingTimezone;
  return (
    <div className="grid min-w-0 gap-4">
      <Card className="min-w-0 gap-3 p-5">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <UserRound aria-hidden size={18} /> Account
        </h2>
        <dl className="grid gap-3">
          <div className="grid gap-1">
            <dt className="supporting">Email</dt>
            <dd className="break-words">{settings.email ?? "Unavailable"}</dd>
          </div>
          <div className="grid gap-1">
            <dt className="supporting">Reporting timezone</dt>
            <dd>{zone ?? "Unavailable"}</dd>
          </div>
        </dl>
        <p className="supporting">
          Your email address and reporting timezone are shown for reference and cannot be
          changed here.
        </p>
      </Card>

      <Card className="min-w-0 gap-3 p-5">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Palette aria-hidden size={18} /> Appearance
          </h2>
          <p className="supporting">Saved in this browser.</p>
        </div>
        <ThemeOptions />
      </Card>

      <Card className="min-w-0 gap-3 p-5">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Mail aria-hidden size={18} /> Weekly report emails
        </h2>
        {(settings.weeklyEmailEnabled || settings.deliveryConfigured) && (
          <div id="email-terms" className="grid gap-2">
            <p>
              Each Monday at about 8 AM in your reporting timezone, we email a summary of
              the week that just ended.
            </p>
            <p>
              The email contains totals only: tasks completed, due-task progress,
              completion and on-time rates, and overdue tasks. It never includes task
              titles, descriptions or subject names.
            </p>
            <p>
              Emails are sent through Resend, a third-party email provider based in the
              United States. Resend processes your email address and these totals to
              deliver the email and keeps delivery records for up to 30 days.
            </p>
            <p>
              You can turn weekly emails off at any time here or from any report email.
            </p>
          </div>
        )}
        <EmailPreference
          enabled={settings.weeklyEmailEnabled}
          configured={settings.deliveryConfigured}
          since={
            settings.consentedAt
              ? formatInstant(settings.consentedAt, zone ?? "UTC")
              : null
          }
        />
      </Card>

      <Card className="min-w-0 gap-2 p-5">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <MessageSquare aria-hidden size={18} /> Feedback and privacy
        </h2>
        <p>{product.name} is in beta. Tell us what is confusing, broken or missing.</p>
        <div className="flex flex-wrap gap-x-5">
          <a className={settingsLink} href={feedbackHref}>
            Send feedback
          </a>
          <Link className={settingsLink} href="/privacy" prefetch={false}>
            Privacy notice
          </Link>
          <a className={settingsLink} href={deletionHref}>
            Ask to delete my account
          </a>
        </div>
      </Card>
    </div>
  );
}

export default async function Settings() {
  // Identity is verified before any output streams, so anonymous requests
  // receive an HTTP redirect rather than a rendered shell.
  if (!(await verifiedUserId())) redirect("/login");
  return (
    <ApplicationShell activeId="settings" mode="authenticated">
      <PageHeading
        title="Settings"
        description="Your account, appearance and email preferences."
      />
      <Suspense fallback={<LoadingBlocks label="Loading settings…" />}>
        <SettingsData />
      </Suspense>
    </ApplicationShell>
  );
}
