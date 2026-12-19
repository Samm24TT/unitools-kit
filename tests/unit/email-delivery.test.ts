import { describe, expect, it } from "vitest";
import {
  deliveryStatuses,
  deliveryStatusView,
  isWeeklyEmailDeliveryConfigured,
} from "@/lib/email-delivery";

const zone = "Asia/Kuala_Lumpur";
const record = (status: string, extra: Partial<Record<string, string | null>> = {}) => ({
  status,
  scheduled_for: "2026-12-21T00:00:00+00:00",
  accepted_at: null,
  delivered_at: null,
  ...extra,
});

describe("delivery configuration", () => {
  it("counts only the exact enabled setting", () => {
    expect(isWeeklyEmailDeliveryConfigured("enabled")).toBe(true);
    for (const value of [undefined, "", "true", "ENABLED", " enabled"])
      expect(isWeeklyEmailDeliveryConfigured(value)).toBe(false);
  });
});

describe("delivery status for students", () => {
  it("never presents provider acceptance as delivery", () => {
    const accepted = deliveryStatusView(
      record("accepted", { accepted_at: "2026-12-21T00:01:00+00:00" }),
      zone,
    );
    expect(accepted?.label).toBe("Sent to email provider");
    expect(accepted?.detail).toContain("Mon 21 Dec 2026, 8:01 AM");
    expect(accepted?.detail).toContain("has not been confirmed");
    const delivered = deliveryStatusView(
      record("delivered", { delivered_at: "2026-12-21T00:02:00+00:00" }),
      zone,
    );
    expect(delivered?.label).toBe("Delivered");
    expect(delivered?.detail).toContain("8:02 AM");
  });

  it("describes every status without internal details", () => {
    for (const status of deliveryStatuses) {
      const view = deliveryStatusView(record(status), zone);
      expect(view, status).not.toBeNull();
      expect(`${view?.label} ${view?.detail}`).not.toMatch(
        /consent_withdrawn|recipient|hash|lease|provider_message|idempotency|[0-9a-f]{8}-[0-9a-f]{4}/i,
      );
    }
    expect(deliveryStatusView(record("claimed"), zone)?.label).toBe("Queued");
    expect(deliveryStatusView(record("unconfirmed"), zone)?.label).toBe("Not confirmed");
    expect(deliveryStatusView(record("cancelled"), zone)?.label).toBe("Not sent");
    expect(deliveryStatusView(record("bounced"), zone)?.label).toBe("Not delivered");
    expect(deliveryStatusView(record("unknown"), zone)).toBeNull();
  });
});
