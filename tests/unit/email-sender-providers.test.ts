import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildProviderRequest,
  classifyResendResponse,
  createDryRunProvider,
  createResendProvider,
  resendEndpoint,
} from "@/lib/email-sender/providers";

// A fictional key in Resend's format. Never a real credential.
const apiKey = "re_fictional_test_key_000";
const key = "11111111-1111-4111-8111-111111111111";
const message = {
  from: "UniTools Kit <reports@example.test>",
  to: "student@example.test",
  subject: "Subject",
  html: "<p>Hi</p>",
  text: "Hi",
  headers: {
    "X-UniTools-Template": "report-email-1",
    "List-Unsubscribe-Post": "x",
    "List-Unsubscribe": "<u>",
  },
};

afterEach(() => vi.unstubAllGlobals());

describe("provider requests", () => {
  it("serializes in a fixed order with sorted headers", () => {
    const request = buildProviderRequest(message, key);
    expect(request.idempotencyKey).toBe(key);
    expect(request.body).toBe(
      JSON.stringify({
        from: message.from,
        to: [message.to],
        subject: "Subject",
        html: "<p>Hi</p>",
        text: "Hi",
        headers: {
          "List-Unsubscribe": "<u>",
          "List-Unsubscribe-Post": "x",
          "X-UniTools-Template": "report-email-1",
        },
      }),
    );
    expect(
      buildProviderRequest({ ...message, headers: { ...message.headers } }, key),
    ).toEqual(request);
    expect(() => buildProviderRequest(message, "caller-chosen-key")).toThrow();
  });
});

describe("Resend response classification", () => {
  const cases: [number, unknown, string, boolean][] = [
    [200, { id: "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794" }, "accepted", false],
    [200, {}, "uncertain", true],
    [200, { id: "" }, "uncertain", true],
    [409, { name: "invalid_idempotent_request" }, "idempotency_mismatch", false],
    [409, { name: "concurrent_idempotent_requests" }, "concurrent_request", false],
    [409, { name: "resource_locked" }, "uncertain", true],
    [429, { name: "rate_limit_exceeded" }, "rate_limited", true],
    [429, { name: "daily_quota_exceeded" }, "rate_limited", true],
    [429, { name: "monthly_quota_exceeded" }, "rate_limited", true],
    [401, { name: "missing_api_key" }, "rate_limited", true],
    [403, { name: "validation_error" }, "rate_limited", true],
    [403, { name: "email_above_quota" }, "rate_limited", true],
    [404, null, "rate_limited", true],
    [405, null, "rate_limited", true],
    [400, { name: "validation_error" }, "rejected", false],
    [422, { name: "invalid_parameter" }, "rejected", false],
    [451, null, "rejected", false],
    [500, { name: "application_error" }, "uncertain", true],
    [503, { name: "service_unavailable" }, "uncertain", true],
    [502, null, "uncertain", true],
  ];
  it.each(cases)("maps HTTP %i %j to %s", (status, body, outcome, halt) => {
    const result = classifyResendResponse(status, body);
    expect(result.outcome).toBe(outcome);
    expect(result.halt).toBe(halt);
    if (outcome === "accepted")
      expect(result.messageId).toBe((body as { id: string }).id);
    else expect(result.messageId).toBeUndefined();
  });

  it("distinguishes both 409 categories", () => {
    expect(
      classifyResendResponse(409, { name: "invalid_idempotent_request" }).outcome,
    ).not.toBe(
      classifyResendResponse(409, { name: "concurrent_idempotent_requests" }).outcome,
    );
  });

  it("keeps provider text out of log categories", () => {
    const result = classifyResendResponse(422, {
      name: "Bad <student@example.test>",
      message: "x",
    });
    expect(result.category).toBe("rejected_422");
  });
});

describe("Resend adapter", () => {
  it("posts the exact body with the idempotency key and API key", async () => {
    const fetch = vi.fn(async () =>
      Response.json({ id: "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794" }, { status: 200 }),
    );
    const provider = createResendProvider({ apiKey, fetch });
    const request = buildProviderRequest(message, key);
    expect(await provider.send(request)).toMatchObject({ outcome: "accepted" });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(resendEndpoint);
    expect(init.method).toBe("POST");
    expect(init.body).toBe(request.body);
    expect(init.redirect).toBe("error");
    expect(init.headers).toEqual({
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    });
  });

  it("treats timeouts and network failures as uncertain", async () => {
    const hanging = createResendProvider({
      apiKey,
      timeoutMs: 5,
      fetch: (_, init) =>
        new Promise((_resolve, reject) =>
          init.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
        ),
    });
    expect(await hanging.send(buildProviderRequest(message, key))).toEqual({
      outcome: "uncertain",
      category: "timeout",
      halt: true,
    });
    const failing = createResendProvider({
      apiKey,
      fetch: async () => {
        throw new TypeError("network");
      },
    });
    expect(await failing.send(buildProviderRequest(message, key))).toMatchObject({
      outcome: "uncertain",
      category: "network_error",
    });
    const html = createResendProvider({
      apiKey,
      fetch: async () => new Response("<html>bad gateway</html>", { status: 502 }),
    });
    expect(await html.send(buildProviderRequest(message, key))).toMatchObject({
      outcome: "uncertain",
    });
  });

  it("refuses a malformed API key", () => {
    expect(() => createResendProvider({ apiKey: "sk_live_x", fetch: vi.fn() })).toThrow();
  });
});

describe("dry-run provider", () => {
  it("never uses the network", async () => {
    const fetch = vi.fn(() => {
      throw new Error("network used");
    });
    vi.stubGlobal("fetch", fetch);
    const provider = createDryRunProvider();
    expect(await provider.send(buildProviderRequest(message, key))).toMatchObject({
      outcome: "accepted",
      category: "dry_run",
    });
    expect(provider.requests).toBe(1);
    expect(fetch).not.toHaveBeenCalled();
  });
});
