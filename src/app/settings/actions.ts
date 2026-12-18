"use server";

import { revalidatePath } from "next/cache";
import { isWeeklyEmailDeliveryConfigured } from "@/lib/email-delivery";
import { taskClient } from "@/lib/task-data";

export type EmailPreferenceState = {
  message?: string;
  success?: boolean;
};

/**
 * Turns weekly report emails on or off for the verified student. The only
 * value read from the form is the requested preference; identity comes from
 * verified Auth claims, and only weekly_email_enabled is written. The database
 * records or clears the consent instant itself.
 */
export async function updateWeeklyEmail(
  _: EmailPreferenceState,
  form: FormData,
): Promise<EmailPreferenceState> {
  const requested = form.get("weekly_email");
  if (requested !== "on" && requested !== "off")
    return { message: "Your email preference could not be saved. Please try again." };
  const enabled = requested === "on";
  try {
    const session = await taskClient(true);
    if (!session) return { message: "Sign in to change your settings." };
    // Opting in needs configured delivery. Opting out is always allowed.
    if (enabled && !isWeeklyEmailDeliveryConfigured(process.env.WEEKLY_EMAIL_DELIVERY))
      return {
        message:
          "Weekly emails cannot be turned on until email delivery is set up. Nothing was changed.",
      };
    const { data, error } = await session.client
      .from("profiles")
      .update({ weekly_email_enabled: enabled })
      .eq("user_id", session.owner)
      .select("weekly_email_enabled")
      .maybeSingle();
    if (error || !data || data.weekly_email_enabled !== enabled)
      return { message: "Your email preference could not be saved. Please try again." };
    revalidatePath("/settings");
    revalidatePath("/reports");
    return {
      success: true,
      message: enabled ? "Weekly emails turned on." : "Weekly emails turned off.",
    };
  } catch {
    return { message: "Your email preference could not be saved. Please try again." };
  }
}
