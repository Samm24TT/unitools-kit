import { renderReportEmail, sampleReportEmailPayloads } from "../report-email.ts";
import { sha256Hex } from "./encoding.ts";
import type { ClaimedEmail, SenderDatabase } from "./database.ts";
import {
  buildProviderRequest,
  type DeliveryOutcome,
  type EmailProvider,
  type ProviderResult,
} from "./providers.ts";
import {
  deriveUnsubscribeToken,
  unsubscribeTokenHash,
  unsubscribeUrls,
} from "./unsubscribe.ts";

/**
 * The weekly report email sender.
 *
 * One run consumes one single-use run token and processes one bounded batch:
 *
 * 1. claim_report_emails consumes the token and leases up to batchSize due
 *    emails, returning the current confirmed address for this attempt only.
 * 2. For each email, the sender renders the stored totals-only payload with
 *    the versioned template, derives its unsubscribe token and builds the exact
 *    provider request, then calls prepare_report_email, which rechecks the
 *    account, consent and recipient under the lease and requires the request
 *    and unsubscribe hashes to match the first attempt.
 * 3. Only after prepare returns true does the provider receive the request,
 *    with the delivery id as its idempotency key.
 * 4. complete_report_email records the outcome under the lease. The database
 *    owns retry timing, attempt limits and the idempotency window.
 *
 * The sender never decides recipients, accounts, reports or content: all of
 * them come from the claim. After a rate limit, provider outage or time
 * budget, it stops starting sends and records the rest as not sent, so they
 * retry with backoff instead of waiting for their leases to expire, which the
 * database would treat as uncertain.
 */

export type SenderSettings = {
  appUrl: string;
  from: string;
  batchSize: number;
  unsubscribeKey: CryptoKey;
  /** Minimum gap between provider calls. Resend allows 10 requests a second. */
  minIntervalMs: number;
  /** Stop starting provider calls after this long, well inside the lease. */
  budgetMs: number;
};

export type SenderClock = {
  now(): number;
  sleep(ms: number): Promise<void>;
};

export const systemClock: SenderClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** Operational log fields: counts and fixed labels only, never personal data. */
export type SenderLogEvent = Record<string, string | number | boolean>;
export type SenderLog = (event: SenderLogEvent) => void;

export type LiveRunSummary = {
  mode: "live";
  claimed: number;
  accepted: number;
  /** Rejected by the provider or not renderable; never retried. */
  rejected: number;
  /** Retried later by the database (rate limits, concurrent requests). */
  retrying: number;
  /** May have been sent; retried only inside the idempotency window. */
  uncertain: number;
  /** Not sent because the pre-send check refused (consent, recipient, lease or request change). */
  notSent: number;
  /** Not attempted in this run after a halt or the time budget; retried later. */
  deferred: number;
  /** The outcome could not be recorded because the lease was lost. */
  leaseLost: number;
  halted: boolean;
};

const maxRecipientLength = 254;
const recipientPattern =
  /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/;

export function isSendableRecipient(value: string) {
  return value.length <= maxRecipientLength && recipientPattern.test(value);
}

/** The exact request for one email. Identical inputs give identical bytes. */
export async function buildEmailRequest(input: {
  deliveryId: string;
  recipient: string;
  payload: unknown;
  appUrl: string;
  from: string;
  unsubscribeKey: CryptoKey;
}) {
  if (!isSendableRecipient(input.recipient))
    throw new Error("Recipient cannot be sent to");
  const token = await deriveUnsubscribeToken(input.unsubscribeKey, input.deliveryId);
  const urls = unsubscribeUrls(input.appUrl, token);
  const rendered = renderReportEmail({
    payload: input.payload,
    appUrl: input.appUrl,
    unsubscribeUrl: urls.page,
    oneClickUnsubscribeUrl: urls.oneClick,
  });
  const request = buildProviderRequest(
    {
      from: input.from,
      to: input.recipient,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      headers: rendered.headers,
    },
    input.deliveryId,
  );
  return {
    request,
    requestSha256: await sha256Hex(request.body),
    unsubscribeHash: await unsubscribeTokenHash(token),
  };
}

export async function runLiveSender(input: {
  runToken: string;
  database: SenderDatabase;
  provider: EmailProvider;
  settings: SenderSettings;
  clock?: SenderClock;
  log?: SenderLog;
}): Promise<LiveRunSummary> {
  const { database, provider, settings } = input;
  const clock = input.clock ?? systemClock;
  const log = input.log ?? (() => {});
  const started = clock.now();
  const claims = await database.claim(input.runToken, settings.batchSize);
  const summary: LiveRunSummary = {
    mode: "live",
    claimed: claims.length,
    accepted: 0,
    rejected: 0,
    retrying: 0,
    uncertain: 0,
    notSent: 0,
    deferred: 0,
    leaseLost: 0,
    halted: false,
  };
  let haltCategory = "";
  let lastSend = Number.NEGATIVE_INFINITY;

  const finish = async (
    claim: ClaimedEmail,
    outcome: DeliveryOutcome,
    messageId?: string,
  ) => {
    if (
      !(await database.complete(claim.deliveryId, claim.leaseToken, outcome, messageId))
    ) {
      summary.leaseLost += 1;
      return false;
    }
    return true;
  };

  for (const claim of claims) {
    if (summary.halted || clock.now() - started >= settings.budgetMs) {
      // Certainly not sent in this run: retried with backoff.
      if (await finish(claim, "rate_limited")) summary.deferred += 1;
      continue;
    }

    let built: Awaited<ReturnType<typeof buildEmailRequest>>;
    try {
      built = await buildEmailRequest({
        deliveryId: claim.deliveryId,
        recipient: claim.recipient,
        payload: claim.payload,
        appUrl: settings.appUrl,
        from: settings.from,
        unsubscribeKey: settings.unsubscribeKey,
      });
    } catch {
      // A payload the template refuses or an address that cannot be sent to
      // will not change on retry. Nothing reached the provider.
      if (await finish(claim, "rejected")) summary.rejected += 1;
      log({ event: "report_email_not_renderable" });
      continue;
    }

    if (
      !(await database.prepare(
        claim.deliveryId,
        claim.leaseToken,
        built.requestSha256,
        built.unsubscribeHash,
      ))
    ) {
      summary.notSent += 1;
      continue;
    }

    const wait = lastSend + settings.minIntervalMs - clock.now();
    if (wait > 0) await clock.sleep(wait);
    lastSend = clock.now();
    let result: ProviderResult;
    try {
      result = await provider.send(built.request);
    } catch {
      result = { outcome: "uncertain", category: "provider_error", halt: true };
    }
    if (result.halt) {
      summary.halted = true;
      haltCategory = result.category;
    }
    if (!(await finish(claim, result.outcome, result.messageId))) continue;
    if (result.outcome === "accepted") summary.accepted += 1;
    else if (result.outcome === "rejected" || result.outcome === "idempotency_mismatch")
      summary.rejected += 1;
    else if (result.outcome === "rate_limited") summary.retrying += 1;
    else summary.uncertain += 1;
  }

  log({
    event: "report_email_run",
    provider: provider.name,
    ...summary,
    ...(haltCategory ? { halt_category: haltCategory } : {}),
    elapsed_ms: clock.now() - started,
  });
  return summary;
}

export type DryRunSummary = {
  mode: "dry-run";
  rendered: number;
  providerContacted: false;
  databaseContacted: false;
};

// Fixed fictional identities for dry runs. example.com is reserved for examples.
const dryRunDeliveries = [
  { id: "00000000-0000-4000-8000-000000000001", payload: sampleReportEmailPayloads.week },
  {
    id: "00000000-0000-4000-8000-000000000002",
    payload: sampleReportEmailPayloads.empty,
  },
];
export const dryRunRecipient = "student@example.com";

/**
 * Dry run: exercises rendering, unsubscribe derivation, request building and
 * hashing on fictional payloads, and hands each request to the network-free
 * dry-run provider. It never calls the database, so it cannot claim, prepare
 * or complete a genuine delivery, consume an attempt or affect any account.
 */
export async function runDrySender(input: {
  provider: EmailProvider;
  settings: Pick<SenderSettings, "appUrl" | "from" | "unsubscribeKey">;
  log?: SenderLog;
}): Promise<DryRunSummary> {
  if (input.provider.name !== "dry-run")
    throw new Error("A dry run needs the dry-run provider");
  let rendered = 0;
  for (const delivery of dryRunDeliveries) {
    const built = await buildEmailRequest({
      deliveryId: delivery.id,
      recipient: dryRunRecipient,
      payload: delivery.payload,
      appUrl: input.settings.appUrl,
      from: input.settings.from,
      unsubscribeKey: input.settings.unsubscribeKey,
    });
    await input.provider.send(built.request);
    rendered += 1;
  }
  const summary: DryRunSummary = {
    mode: "dry-run",
    rendered,
    providerContacted: false,
    databaseContacted: false,
  };
  input.log?.({ event: "report_email_dry_run", rendered });
  return summary;
}
