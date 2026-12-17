import { describe, expect, it } from "vitest";
import type { ClaimedEmail, SenderDatabase } from "@/lib/email-sender/database";
import { SenderAuthorizationError } from "@/lib/email-sender/database";
import { createDryRunProvider, type DeliveryOutcome } from "@/lib/email-sender/providers";
import {
  buildEmailRequest,
  isSendableRecipient,
  runDrySender,
  runLiveSender,
  type SenderClock,
  type SenderLogEvent,
  type SenderSettings,
} from "@/lib/email-sender/sender";
import {
  deriveUnsubscribeToken,
  importUnsubscribeKey,
} from "@/lib/email-sender/unsubscribe";
import { sampleReportEmailPayloads } from "@/lib/report-email";
import { createFictionalProvider } from "../fixtures/fictional-email-provider";

// Fictional data only.
const runToken = "ab".repeat(32);
const secret = new Uint8Array(32).fill(7);
const ids = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
];
const recipient = "student.one@example.test";

function claim(index: number, overrides: Partial<ClaimedEmail> = {}): ClaimedEmail {
  return {
    deliveryId: ids[index],
    idempotencyKey: ids[index],
    leaseToken: `aaaaaaaa-0000-4000-8000-00000000000${index}`,
    attempt: 1,
    recipient,
    payload: sampleReportEmailPayloads.week,
    requestSha256: null,
    ...overrides,
  };
}

type Prepared = { id: string; lease: string; request: string; unsubscribe: string };
type Completed = {
  id: string;
  lease: string;
  outcome: DeliveryOutcome;
  messageId?: string;
};

function fakeDatabase(
  claims: ClaimedEmail[],
  options: { prepare?: (id: string) => boolean; complete?: (id: string) => boolean } = {},
) {
  const prepared: Prepared[] = [];
  const completed: Completed[] = [];
  const database: SenderDatabase = {
    async claim(token, max) {
      expect(token).toBe(runToken);
      return claims.slice(0, max);
    },
    async prepare(id, lease, request, unsubscribe) {
      prepared.push({ id, lease, request, unsubscribe });
      return options.prepare?.(id) ?? true;
    },
    async complete(id, lease, outcome, messageId) {
      completed.push({ id, lease, outcome, ...(messageId ? { messageId } : {}) });
      return options.complete?.(id) ?? true;
    },
  };
  return { database, prepared, completed };
}

function fakeClock(start = 1_000_000) {
  let now = start;
  const sleeps: number[] = [];
  const clock: SenderClock & { advance(ms: number): void; sleeps: number[] } = {
    now: () => now,
    async sleep(ms) {
      sleeps.push(ms);
      now += ms;
    },
    advance(ms) {
      now += ms;
    },
    sleeps,
  };
  return clock;
}

async function settings(
  overrides: Partial<SenderSettings> = {},
): Promise<SenderSettings> {
  return {
    appUrl: "https://app.example.test/",
    from: "UniTools Kit <reports@example.test>",
    batchSize: 10,
    unsubscribeKey: await importUnsubscribeKey(secret),
    minIntervalMs: 250,
    budgetMs: 90_000,
    ...overrides,
  };
}

function capture() {
  const events: SenderLogEvent[] = [];
  return { events, log: (event: SenderLogEvent) => events.push(event) };
}

describe("live weekly email sender", () => {
  it("sends each claimed email once, after the pre-send check, with a stable key", async () => {
    const { database, prepared, completed } = fakeDatabase([claim(0), claim(1)]);
    const provider = createFictionalProvider();
    const { events, log } = capture();
    const summary = await runLiveSender({
      runToken,
      database,
      provider,
      settings: await settings(),
      clock: fakeClock(),
      log,
    });

    expect(summary).toMatchObject({
      claimed: 2,
      accepted: 2,
      rejected: 0,
      notSent: 0,
      halted: false,
    });
    expect(provider.sent).toBe(2);
    expect(provider.calls.map((call) => call.idempotencyKey)).toEqual([ids[0], ids[1]]);
    expect(prepared.map((call) => call.id)).toEqual([ids[0], ids[1]]);
    expect(completed).toEqual([
      {
        id: ids[0],
        lease: claim(0).leaseToken,
        outcome: "accepted",
        messageId: provider.keys.get(ids[0])!.id,
      },
      {
        id: ids[1],
        lease: claim(1).leaseToken,
        outcome: "accepted",
        messageId: provider.keys.get(ids[1])!.id,
      },
    ]);

    // The recorded hashes are of exactly the bytes the provider received.
    const expected = await buildEmailRequest({
      deliveryId: ids[0],
      recipient,
      payload: sampleReportEmailPayloads.week,
      appUrl: "https://app.example.test/",
      from: "UniTools Kit <reports@example.test>",
      unsubscribeKey: await importUnsubscribeKey(secret),
    });
    expect(provider.calls[0]).toEqual(expected.request);
    expect(prepared[0].request).toBe(expected.requestSha256);
    expect(prepared[0].unsubscribe).toBe(expected.unsubscribeHash);

    const body = JSON.parse(provider.calls[0].body);
    expect(Object.keys(body)).toEqual([
      "from",
      "to",
      "subject",
      "html",
      "text",
      "headers",
    ]);
    expect(body.to).toEqual([recipient]);
    const token = await deriveUnsubscribeToken(
      await importUnsubscribeKey(secret),
      ids[0],
    );
    expect(body.headers["List-Unsubscribe"]).toBe(
      `<https://app.example.test/unsubscribe/one-click?token=${token}>`,
    );
    expect(body.text).toContain(`https://app.example.test/unsubscribe?token=${token}`);

    // Logs carry counts and fixed labels only.
    const logged = JSON.stringify(events);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event: "report_email_run",
      provider: "fictional",
      accepted: 2,
    });
    for (const secretValue of [
      recipient,
      "@",
      token,
      runToken,
      ids[0],
      expected.requestSha256,
    ])
      expect(logged).not.toContain(secretValue);
  });

  it("builds byte-identical requests for every retry of one email", async () => {
    const key = await importUnsubscribeKey(secret);
    const input = {
      deliveryId: ids[0],
      recipient,
      payload: sampleReportEmailPayloads.week,
      appUrl: "https://app.example.test/",
      from: "UniTools Kit <reports@example.test>",
      unsubscribeKey: key,
    };
    const first = await buildEmailRequest(input);
    const retry = await buildEmailRequest({
      ...input,
      unsubscribeKey: await importUnsubscribeKey(secret),
    });
    expect(retry).toEqual(first);
    // A different email, sender address or key changes the request.
    expect(
      (await buildEmailRequest({ ...input, deliveryId: ids[1] })).requestSha256,
    ).not.toBe(first.requestSha256);
    expect(
      (await buildEmailRequest({ ...input, from: "Other <other@example.test>" }))
        .requestSha256,
    ).not.toBe(first.requestSha256);
    const otherKey = await importUnsubscribeKey(new Uint8Array(32).fill(8));
    const rotated = await buildEmailRequest({ ...input, unsubscribeKey: otherKey });
    expect(rotated.unsubscribeHash).not.toBe(first.unsubscribeHash);
  });

  it("never duplicates an email when an uncertain attempt is retried with the same key", async () => {
    // First run: the provider sends, then the response is lost.
    const provider = createFictionalProvider((_, call) =>
      call === 1
        ? { outcome: "uncertain", category: "sent_then_timeout", halt: true }
        : undefined,
    );
    const first = fakeDatabase([claim(0)]);
    const s = await settings();
    expect(
      await runLiveSender({
        runToken,
        database: first.database,
        provider,
        settings: s,
        clock: fakeClock(),
      }),
    ).toMatchObject({ uncertain: 1, halted: true });
    expect(first.completed[0].outcome).toBe("uncertain");

    // The database retries later, inside the idempotency window.
    const retry = fakeDatabase([
      claim(0, { attempt: 2, requestSha256: first.prepared[0].request }),
    ]);
    expect(
      await runLiveSender({
        runToken,
        database: retry.database,
        provider,
        settings: s,
        clock: fakeClock(),
      }),
    ).toMatchObject({ accepted: 1 });
    expect(retry.prepared[0].request).toBe(first.prepared[0].request);
    expect(provider.calls[1]).toEqual(provider.calls[0]);
    expect(provider.sent).toBe(1);
    expect(retry.completed[0]).toMatchObject({
      outcome: "accepted",
      messageId: provider.keys.get(ids[0])!.id,
    });
  });

  it("records an idempotency mismatch when a retry's request differs", async () => {
    const provider = createFictionalProvider();
    const first = fakeDatabase([claim(0)]);
    await runLiveSender({
      runToken,
      database: first.database,
      provider,
      settings: await settings(),
    });
    // A misconfigured retry that the database failed to catch is still refused by the provider.
    const changed = fakeDatabase([claim(0, { attempt: 2 })]);
    const summary = await runLiveSender({
      runToken,
      database: changed.database,
      provider,
      settings: await settings({ from: "Changed <changed@example.test>" }),
      clock: fakeClock(),
    });
    expect(summary).toMatchObject({ rejected: 1, accepted: 0 });
    expect(changed.completed[0].outcome).toBe("idempotency_mismatch");
    expect(provider.sent).toBe(1);
  });

  it("does not call the provider when the pre-send check refuses", async () => {
    // Consent withdrawn, recipient changed, lease lost or request changed.
    const { database, completed } = fakeDatabase([claim(0), claim(1)], {
      prepare: (id) => id !== ids[0],
    });
    const provider = createFictionalProvider();
    const summary = await runLiveSender({
      runToken,
      database,
      provider,
      settings: await settings(),
      clock: fakeClock(),
    });
    expect(summary).toMatchObject({ claimed: 2, notSent: 1, accepted: 1 });
    expect(provider.calls.map((call) => call.idempotencyKey)).toEqual([ids[1]]);
    expect(completed.map((call) => call.id)).toEqual([ids[1]]);
  });

  it("rejects emails it cannot render or address without contacting the provider", async () => {
    const { database, prepared, completed } = fakeDatabase([
      claim(0, {
        payload: { ...sampleReportEmailPayloads.week, task_title: "Student text" },
      }),
      claim(1, { recipient: "not an address" }),
      claim(2, { recipient: "a@b.test\r\nBcc: x@y.test" }),
    ]);
    const provider = createFictionalProvider();
    const summary = await runLiveSender({
      runToken,
      database,
      provider,
      settings: await settings(),
      clock: fakeClock(),
    });
    expect(summary).toMatchObject({ claimed: 3, rejected: 3 });
    expect(provider.calls).toHaveLength(0);
    expect(prepared).toHaveLength(0);
    expect(completed.map((call) => call.outcome)).toEqual([
      "rejected",
      "rejected",
      "rejected",
    ]);
  });

  it("stops sending after a rate limit and defers the rest as not sent", async () => {
    const { database, completed } = fakeDatabase([claim(0), claim(1), claim(2)]);
    const provider = createFictionalProvider((_, call) =>
      call === 2
        ? { outcome: "rate_limited", category: "rate_limit_exceeded", halt: true }
        : undefined,
    );
    const { events, log } = capture();
    const summary = await runLiveSender({
      runToken,
      database,
      provider,
      settings: await settings(),
      clock: fakeClock(),
      log,
    });
    expect(summary).toMatchObject({
      accepted: 1,
      retrying: 1,
      deferred: 1,
      halted: true,
    });
    expect(provider.calls).toHaveLength(2);
    expect(completed.map((call) => call.outcome)).toEqual([
      "accepted",
      "rate_limited",
      "rate_limited",
    ]);
    expect(events[0]).toMatchObject({ halt_category: "rate_limit_exceeded" });
  });

  it("treats a provider failure as uncertain and stops the run", async () => {
    const { database, completed } = fakeDatabase([claim(0), claim(1)]);
    const provider = createFictionalProvider(() => "throw");
    const summary = await runLiveSender({
      runToken,
      database,
      provider,
      settings: await settings(),
      clock: fakeClock(),
    });
    expect(summary).toMatchObject({ uncertain: 1, deferred: 1, halted: true });
    expect(completed.map((call) => call.outcome)).toEqual(["uncertain", "rate_limited"]);
  });

  it("records concurrent requests for a short retry", async () => {
    const { database, completed } = fakeDatabase([claim(0)]);
    const provider = createFictionalProvider(() => ({
      outcome: "concurrent_request",
      category: "concurrent_idempotent_requests",
      halt: false,
    }));
    const summary = await runLiveSender({
      runToken,
      database,
      provider,
      settings: await settings(),
      clock: fakeClock(),
    });
    expect(summary).toMatchObject({ uncertain: 1, halted: false });
    expect(completed[0].outcome).toBe("concurrent_request");
  });

  it("defers claims once the time budget is spent", async () => {
    const clock = fakeClock();
    const { database, completed } = fakeDatabase([claim(0), claim(1)]);
    const provider = createFictionalProvider(() => {
      clock.advance(60_000);
      return undefined;
    });
    const summary = await runLiveSender({
      runToken,
      database,
      provider,
      settings: await settings({ budgetMs: 30_000 }),
      clock,
    });
    expect(summary).toMatchObject({ accepted: 1, deferred: 1 });
    expect(provider.calls).toHaveLength(1);
    expect(completed.map((call) => call.outcome)).toEqual(["accepted", "rate_limited"]);
  });

  it("counts outcomes it could not record because the lease was lost", async () => {
    const { database } = fakeDatabase([claim(0)], { complete: () => false });
    const summary = await runLiveSender({
      runToken,
      database,
      provider: createFictionalProvider(),
      settings: await settings(),
      clock: fakeClock(),
    });
    expect(summary).toMatchObject({ accepted: 0, leaseLost: 1 });
  });

  it("paces provider calls", async () => {
    const clock = fakeClock();
    const { database } = fakeDatabase([claim(0), claim(1), claim(2)]);
    await runLiveSender({
      runToken,
      database,
      provider: createFictionalProvider(),
      settings: await settings({ minIntervalMs: 250 }),
      clock,
    });
    expect(clock.sleeps).toEqual([250, 250]);
  });

  it("claims no more than the batch size and propagates refused authorization", async () => {
    const { database } = fakeDatabase([claim(0), claim(1), claim(2)]);
    expect(
      await runLiveSender({
        runToken,
        database,
        provider: createFictionalProvider(),
        settings: await settings({ batchSize: 2 }),
        clock: fakeClock(),
      }),
    ).toMatchObject({ claimed: 2 });
    const refusing: SenderDatabase = {
      ...database,
      claim: async () => {
        throw new SenderAuthorizationError();
      },
    };
    await expect(
      runLiveSender({
        runToken,
        database: refusing,
        provider: createFictionalProvider(),
        settings: await settings(),
      }),
    ).rejects.toBeInstanceOf(SenderAuthorizationError);
  });

  it("accepts only single-line addresses", () => {
    expect(isSendableRecipient(recipient)).toBe(true);
    for (const bad of [
      "",
      "no-at.example.test",
      "a@b",
      "a b@example.test",
      "a@b.test\n",
      `${"a".repeat(250)}@b.test`,
    ])
      expect(isSendableRecipient(bad)).toBe(false);
  });
});

describe("dry-run weekly email sender", () => {
  it("renders fictional emails without a database or network provider", async () => {
    const provider = createDryRunProvider();
    const { events, log } = capture();
    const s = await settings();
    const summary = await runDrySender({ provider, settings: s, log });
    expect(summary).toEqual({
      mode: "dry-run",
      rendered: 2,
      providerContacted: false,
      databaseContacted: false,
    });
    expect(provider.requests).toBe(2);
    expect(events).toEqual([{ event: "report_email_dry_run", rendered: 2 }]);
  });

  it("refuses any provider other than the dry-run provider", async () => {
    await expect(
      runDrySender({ provider: createFictionalProvider(), settings: await settings() }),
    ).rejects.toThrow();
  });
});
