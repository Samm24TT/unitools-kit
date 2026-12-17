"use server";

import { unsubscribeWithToken } from "@/lib/unsubscribe";

export type UnsubscribeState = {
  message?: string;
  success?: boolean;
};

/**
 * The confirmation button on /unsubscribe. A server action always arrives as
 * a POST, so opening the emailed link never changes the preference. The only
 * value read is the token; the database decides whose preference it turns off.
 */
export async function confirmUnsubscribe(
  _: UnsubscribeState,
  form: FormData,
): Promise<UnsubscribeState> {
  const result = await unsubscribeWithToken(form.get("token"));
  if (result === "invalid")
    return {
      message:
        "This unsubscribe link is not valid. You can turn off weekly emails in Settings.",
    };
  if (result === "unavailable")
    return {
      message:
        "Your request could not be processed. Please try again, or turn off weekly emails in Settings.",
    };
  return {
    success: true,
    message:
      "Weekly report emails are now off for the account this link was sent to, unless the link has expired. You can check in Settings.",
  };
}
