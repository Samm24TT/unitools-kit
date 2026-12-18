import { formatInstant } from "./reports";

/**
 * Whether weekly report email delivery is configured. Only the exact server
 * setting WEEKLY_EMAIL_DELIVERY=enabled counts. Until then students cannot opt
 * in, but anyone already opted in can always opt out.
 */
export function isWeeklyEmailDeliveryConfigured(value: string | undefined) {
  return value === "enabled";
}

/** Statuses students may read from email_deliveries. */
export const deliveryStatuses = [
  "scheduled",
  "claimed",
  "retry_wait",
  "accepted",
  "delivered",
  "bounced",
  "failed",
  "unconfirmed",
  "cancelled",
  "expired",
] as const;
export type DeliveryStatus = (typeof deliveryStatuses)[number];

/** The student-readable delivery fields, as granted to authenticated users. */
export type DeliveryRecord = {
  status: string;
  scheduled_for: string;
  accepted_at: string | null;
  delivered_at: string | null;
};

/**
 * A plain description of one report email's state. Provider acceptance is
 * never presented as delivery, and no identifier, hash or provider error is
 * shown.
 */
export function deliveryStatusView(record: DeliveryRecord, timeZone: string) {
  const status = record.status as DeliveryStatus;
  switch (status) {
    case "scheduled":
    case "claimed":
    case "retry_wait":
      return {
        label: "Queued",
        detail: `This report's email is waiting to be sent. It was scheduled for ${formatInstant(record.scheduled_for, timeZone)}.`,
      };
    case "accepted":
      return {
        label: "Sent to email provider",
        detail: `The email provider accepted it${record.accepted_at ? ` at ${formatInstant(record.accepted_at, timeZone)}` : ""}. Delivery to your inbox has not been confirmed.`,
      };
    case "delivered":
      return {
        label: "Delivered",
        detail: `Delivered to your inbox${record.delivered_at ? ` at ${formatInstant(record.delivered_at, timeZone)}` : ""}.`,
      };
    case "bounced":
      return {
        label: "Not delivered",
        detail: "The email could not be delivered to your address.",
      };
    case "unconfirmed":
      return {
        label: "Not confirmed",
        detail: "We could not confirm whether this email was sent.",
      };
    case "cancelled":
      return {
        label: "Not sent",
        detail:
          "It was cancelled because weekly emails were turned off or your account changed.",
      };
    case "failed":
    case "expired":
      return { label: "Not sent", detail: "This report's email could not be sent." };
    default:
      return null;
  }
}
