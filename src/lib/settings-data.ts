import "server-only";
import { isWeeklyEmailDeliveryConfigured } from "./email-delivery";
import { loadCurrentReport } from "./report-data";
import { taskClient } from "./task-data";

export type SettingsData = {
  email: string | null;
  weeklyEmailEnabled: boolean;
  consentedAt: string | null;
  /** The timezone of the current reporting period, or null when unavailable. */
  reportingTimezone: string | null;
  deliveryConfigured: boolean;
};

/** Reads the verified student's settings. Never accepts an owner from the client. */
export async function loadSettings(): Promise<SettingsData> {
  const session = await taskClient();
  if (!session) throw new Error("Settings unavailable");
  const [user, profile, report] = await Promise.all([
    session.client.auth.getUser(),
    session.client
      .from("profiles")
      .select("weekly_email_enabled, weekly_email_consented_at")
      .eq("user_id", session.owner)
      .single(),
    loadCurrentReport().catch(() => null),
  ]);
  if (profile.error || !profile.data) throw new Error("Settings unavailable");
  return {
    email: user.data.user?.id === session.owner ? (user.data.user.email ?? null) : null,
    weeklyEmailEnabled: profile.data.weekly_email_enabled,
    consentedAt: profile.data.weekly_email_consented_at,
    reportingTimezone: report?.reportingTimezone ?? null,
    deliveryConfigured: isWeeklyEmailDeliveryConfigured(
      process.env.WEEKLY_EMAIL_DELIVERY,
    ),
  };
}
