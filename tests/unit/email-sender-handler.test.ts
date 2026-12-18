import { afterEach, describe, expect, it, vi } from "vitest";
import { parseClaimRows, SenderDatabaseError } from "@/lib/email-sender/database";
import { toBase64Url } from "@/lib/email-sender/encoding";
import {
  handleSenderRequest,
  readSenderConfig,
  type SenderEnvironment,
} from "@/lib/email-sender/handler";
import type { SenderLogEvent } from "@/lib/email-sender/sender";
import { sampleReportEmailPayloads } from "@/lib/report-email";

// Fictional configuration. None of these are real credentials.
const runToken = "0123456789abcdef".repeat(4);
const secret = toBase64Url(new Uint8Array(32).fill(5));
const serviceKey = "fictional-service-role-key-for-tests";
const resendKey = "re_fictional_test_key_000";
const live: SenderEnvironment = {
  EMAIL_SENDER_MODE: "live",
  EMAIL_PROVIDER: "resend",
  RESEND_API_KEY: resendKey,
  EMAIL_FROM: "UniTools Kit <reports@example.test>",
  APP_URL: "https://app.example.test",
  EMAIL_UNSUBSCRIBE_SECRET: secret,
  SUPABASE_URL: "https://project.example.test",
  SUPABASE_SERVICE_ROLE_KEY: serviceKey,
};
const deliveryId = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
const lease = "6fa459ea-ee8a-4ca4-894e-db77e160355e";

function post(body: unknown, type = "application/json") {
  return new Request("https://functions.example.test/send-report-emails", {
    method: "POST",
    headers: { "content-type": type },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function capture() {
  const events: SenderLogEvent[] = [];
  return { events, log: (event: SenderLogEvent) => events.push(event) };
}

const noClock = { now: () => 0, sleep: async () => {} };

afterEach(() => vi.unstubAllGlobals());

/** A fake Data API and Resend, reached only through the injected fetch. */
function fakeServices(options: { claimStatus?: number; claimBody?: unknown } = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (url.endsWith("/rpc/claim_report_emails"))
      return Response.json(
        options.claimBody ?? [
          {
            delivery_id: deliveryId,
            idempotency_key: deliveryId,
            lease_token: lease,
            attempt: 1,
            recipient: "student@example.test",
            payload: sampleReportEmailPayloads.week,
            request_sha256: null,
          },
        ],
        { status: options.claimStatus ?? 200 },
      );
    if (url.endsWith("/rpc/prepare_report_email")) return Response.json(true);
    if (url.endsWith("/rpc/complete_report_email")) return Response.json(true);
    if (url === "https://api.resend.com/emails")
      return Response.json({ id: "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794" });
    throw new Error(`unexpected ${url}`);
  });
  return { fetch, calls };
}

describe("sender request contract", () => {
  it("accepts only POST with a JSON body holding just the run token", async () => {
    const { fetch } = fakeServices();
    const env = live;
    const send = (request: Request) =>
      handleSenderRequest(request, env, { fetch, log: () => {} });

    const get = await send(new Request("https://functions.example.test/x"));
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");
    expect((await send(post({ run_token: runToken }, "text/plain"))).status).toBe(415);
    expect((await send(post("{"))).status).toBe(400);
    expect((await send(post([runToken]))).status).toBe(400);
    expect((await send(post({ run_token: 1 }))).status).toBe(400);
    for (const extra of [
      { recipient: "victim@example.test" },
      { owner_id: deliveryId },
      { report_id: deliveryId },
      { html: "<p>spoof</p>" },
      { max_count: 25 },
      { mode: "live" },
    ])
      expect((await send(post({ run_token: runToken, ...extra }))).status).toBe(400);
    expect((await send(post({ run_token: runToken, pad: "x".repeat(600) }))).status).toBe(
      413,
    );
    for (const bad of ["", "abc", runToken.toUpperCase(), `${runToken}0`, "g".repeat(64)])
      expect((await send(post({ run_token: bad }))).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("dry run", () => {
  it("is the default and contacts neither the database nor any provider", async () => {
    const injected = vi.fn();
    const global = vi.fn(() => {
      throw new Error("network used");
    });
    vi.stubGlobal("fetch", global);
    const { events, log } = capture();
    for (const env of [
      {},
      { EMAIL_SENDER_MODE: "dry-run" },
      // Live credentials alone never switch the mode or the provider.
      { ...live, EMAIL_SENDER_MODE: undefined },
    ]) {
      const response = await handleSenderRequest(post({ run_token: runToken }), env, {
        fetch: injected,
        log,
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        mode: "dry-run",
        rendered: 2,
        providerContacted: false,
        databaseContacted: false,
      });
    }
    expect(injected).not.toHaveBeenCalled();
    expect(global).not.toHaveBeenCalled();
    expect(JSON.stringify(events)).not.toContain(serviceKey);
    expect(JSON.stringify(events)).not.toContain(resendKey);
  });

  it("still refuses malformed tokens", async () => {
    const response = await handleSenderRequest(
      post({ run_token: "nope" }),
      {},
      { log: () => {} },
    );
    expect(response.status).toBe(401);
  });
});

describe("live mode", () => {
  it("claims, prepares, sends and completes through the Data API and Resend", async () => {
    const { fetch, calls } = fakeServices();
    const { events, log } = capture();
    const response = await handleSenderRequest(post({ run_token: runToken }), live, {
      fetch,
      log,
      clock: noClock,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      mode: "live",
      claimed: 1,
      accepted: 1,
    });
    expect(calls.map((call) => call.url)).toEqual([
      "https://project.example.test/rest/v1/rpc/claim_report_emails",
      "https://project.example.test/rest/v1/rpc/prepare_report_email",
      "https://api.resend.com/emails",
      "https://project.example.test/rest/v1/rpc/complete_report_email",
    ]);
    expect(JSON.parse(calls[0].init.body as string)).toEqual({
      run_token: runToken,
      max_count: 10,
    });
    expect(calls[0].init.headers).toMatchObject({
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    });
    const prepare = JSON.parse(calls[1].init.body as string);
    expect(prepare.delivery_id).toBe(deliveryId);
    expect(prepare.lease_token).toBe(lease);
    expect(prepare.request_sha256).toMatch(/^\\x[0-9a-f]{64}$/);
    expect(prepare.unsubscribe_token_hash).toMatch(/^\\x[0-9a-f]{64}$/);
    expect(calls[2].init.headers).toMatchObject({
      Authorization: `Bearer ${resendKey}`,
      "Idempotency-Key": deliveryId,
    });
    // The service key never reaches Resend, and the Resend key never reaches the database.
    expect(JSON.stringify(calls[2].init.headers)).not.toContain(serviceKey);
    for (const call of [calls[0], calls[1], calls[3]])
      expect(JSON.stringify(call.init.headers)).not.toContain(resendKey);
    expect(JSON.parse(calls[3].init.body as string)).toEqual({
      delivery_id: deliveryId,
      lease_token: lease,
      outcome: "accepted",
      provider_message_id: "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794",
    });
    const logged = JSON.stringify(events);
    for (const value of [
      "student@example.test",
      runToken,
      serviceKey,
      resendKey,
      deliveryId,
    ])
      expect(logged).not.toContain(value);
  });

  it("returns 401 when the database refuses the run token", async () => {
    const { fetch, calls } = fakeServices({
      claimStatus: 403,
      claimBody: { code: "42501", message: "Invalid or used sender run" },
    });
    const { events, log } = capture();
    const response = await handleSenderRequest(post({ run_token: runToken }), live, {
      fetch,
      log,
    });
    expect(response.status).toBe(401);
    expect(calls).toHaveLength(1);
    expect(events).toEqual([
      { event: "report_email_run_refused", reason: "token_rejected" },
    ]);
  });

  it("returns 503 without detail when the database is unavailable", async () => {
    const { fetch } = fakeServices({
      claimStatus: 500,
      claimBody: { code: "XX000", message: "x" },
    });
    const { events, log } = capture();
    const response = await handleSenderRequest(post({ run_token: runToken }), live, {
      fetch,
      log,
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "sender_unavailable" });
    expect(events).toEqual([{ event: "report_email_run_failed", code: "XX000" }]);
  });

  it("fails closed on incomplete or unknown configuration, naming only the setting", async () => {
    const { fetch } = fakeServices();
    const broken: [SenderEnvironment, string][] = [
      [{ EMAIL_SENDER_MODE: "Live" }, "EMAIL_SENDER_MODE"],
      [{ ...live, EMAIL_PROVIDER: undefined }, "EMAIL_PROVIDER"],
      [{ ...live, EMAIL_PROVIDER: "fictional" }, "EMAIL_PROVIDER"],
      [{ ...live, RESEND_API_KEY: "" }, "RESEND_API_KEY"],
      [{ ...live, EMAIL_UNSUBSCRIBE_SECRET: "short" }, "EMAIL_UNSUBSCRIBE_SECRET"],
      [{ ...live, APP_URL: "http://app.example.test" }, "APP_URL"],
      [{ ...live, APP_URL: "https://app.example.test/path" }, "APP_URL"],
      [{ ...live, EMAIL_FROM: "a@b.test\r\nBcc: c@d.test" }, "EMAIL_FROM"],
      [{ ...live, EMAIL_BATCH_SIZE: "26" }, "EMAIL_BATCH_SIZE"],
      [{ ...live, EMAIL_BATCH_SIZE: "0" }, "EMAIL_BATCH_SIZE"],
      [{ ...live, SUPABASE_SERVICE_ROLE_KEY: undefined }, "SUPABASE_SERVICE_ROLE_KEY"],
      [{ ...live, SUPABASE_URL: "ftp://x" }, "SUPABASE_URL"],
    ];
    for (const [env, field] of broken) {
      const { events, log } = capture();
      const response = await handleSenderRequest(post({ run_token: runToken }), env, {
        fetch,
        log,
      });
      expect(response.status).toBe(500);
      expect(events).toEqual([{ event: "report_email_config_invalid", field }]);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reads batch size and origins from configuration", () => {
    const config = readSenderConfig({ ...live, EMAIL_BATCH_SIZE: "25" });
    expect(config).toMatchObject({
      mode: "live",
      batchSize: 25,
      appUrl: "https://app.example.test/",
      supabaseUrl: "https://project.example.test",
    });
    expect(readSenderConfig({})).toMatchObject({
      mode: "dry-run",
      unsubscribeSecret: null,
    });
  });
});

describe("claim rows", () => {
  const row = {
    delivery_id: deliveryId,
    idempotency_key: deliveryId,
    lease_token: lease,
    attempt: 2,
    recipient: "student@example.test",
    payload: {},
    request_sha256: `\\x${"ab".repeat(32)}`,
  };
  it("decodes the request hash and rejects malformed rows", () => {
    expect(parseClaimRows([row])[0]).toMatchObject({
      attempt: 2,
      requestSha256: "ab".repeat(32),
    });
    for (const bad of [
      { ...row, idempotency_key: lease },
      { ...row, attempt: 6 },
      { ...row, lease_token: "x" },
      { ...row, request_sha256: "\\xabc" },
      { ...row, recipient: null },
    ])
      expect(() => parseClaimRows([bad])).toThrow(SenderDatabaseError);
    expect(() => parseClaimRows({})).toThrow(SenderDatabaseError);
  });
});
