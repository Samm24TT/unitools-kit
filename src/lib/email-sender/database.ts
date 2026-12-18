import type { DeliveryOutcome } from "./providers.ts";

/**
 * The sender's view of the database delivery contract
 * (supabase/migrations/20261217100000_email_deliveries.sql). The sender reads
 * and writes delivery state only through these three functions, which only
 * service_role may call.
 */

export type ClaimedEmail = {
  deliveryId: string;
  /** Stable for every attempt of one email: the delivery id. */
  idempotencyKey: string;
  leaseToken: string;
  attempt: number;
  /** The current confirmed address, for this attempt only. Never stored or logged. */
  recipient: string;
  payload: unknown;
  /** The request hash recorded on the first attempt, as hex, or null. */
  requestSha256: string | null;
};

export interface SenderDatabase {
  /**
   * Consumes the single-use run token and claims up to maxCount due emails,
   * each with a fresh five-minute lease. Throws SenderAuthorizationError for
   * an invalid, expired or consumed token.
   */
  claim(runToken: string, maxCount: number): Promise<ClaimedEmail[]>;
  /**
   * The pre-send check. True only when the lease is still held and the
   * account, consent and recipient still qualify, and the request and
   * unsubscribe hashes match the first attempt (or are recorded now).
   */
  prepare(
    deliveryId: string,
    leaseToken: string,
    requestSha256: string,
    unsubscribeTokenHash: string,
  ): Promise<boolean>;
  /** Records the outcome under the lease; false when the lease was lost. */
  complete(
    deliveryId: string,
    leaseToken: string,
    outcome: DeliveryOutcome,
    providerMessageId?: string,
  ): Promise<boolean>;
}

export class SenderAuthorizationError extends Error {
  constructor() {
    super("Invalid, expired or used sender run token");
    this.name = "SenderAuthorizationError";
  }
}

/** A database or network failure. code is a SQLSTATE or HTTP status only. */
export class SenderDatabaseError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(`Sender database call failed (${code})`);
    this.name = "SenderDatabaseError";
    this.code = code;
  }
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex32 = /^[0-9a-f]{64}$/;

/** PostgREST encodes bytea as \x-prefixed hex. */
function byteaToHex(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value === "string" && /^\\x[0-9a-f]{64}$/.test(value)) return value.slice(2);
  throw new SenderDatabaseError("invalid_response");
}

export function parseClaimRows(rows: unknown): ClaimedEmail[] {
  if (!Array.isArray(rows)) throw new SenderDatabaseError("invalid_response");
  return rows.map((row: unknown) => {
    const fields = (typeof row === "object" && row !== null ? row : {}) as Record<
      string,
      unknown
    >;
    const { delivery_id, idempotency_key, lease_token, attempt, recipient, payload } =
      fields;
    if (
      typeof delivery_id !== "string" ||
      !uuid.test(delivery_id) ||
      idempotency_key !== delivery_id ||
      typeof lease_token !== "string" ||
      !uuid.test(lease_token) ||
      typeof attempt !== "number" ||
      !Number.isInteger(attempt) ||
      attempt < 1 ||
      attempt > 5 ||
      typeof recipient !== "string"
    )
      throw new SenderDatabaseError("invalid_response");
    return {
      deliveryId: delivery_id,
      idempotencyKey: idempotency_key,
      leaseToken: lease_token,
      attempt,
      recipient,
      payload,
      requestSha256: byteaToHex(fields.request_sha256),
    };
  });
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/**
 * Calls the sender functions through the Supabase Data API with the
 * service_role secret key. Used only inside the Edge Function, which is the
 * only place that key exists.
 */
export function createRestSenderDatabase(options: {
  url: string;
  serviceRoleKey: string;
  fetch: Fetch;
  timeoutMs?: number;
}): SenderDatabase {
  const base = new URL("/rest/v1/rpc/", options.url);
  const timeoutMs = options.timeoutMs ?? 15_000;

  async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await options.fetch(new URL(name, base).href, {
        method: "POST",
        headers: {
          apikey: options.serviceRoleKey,
          Authorization: `Bearer ${options.serviceRoleKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(args),
        signal: controller.signal,
        redirect: "error",
      });
    } catch {
      throw new SenderDatabaseError(
        controller.signal.aborted ? "timeout" : "network_error",
      );
    } finally {
      clearTimeout(timer);
    }
    const body: unknown = await response.json().catch(() => null);
    if (response.ok) return body;
    const code =
      typeof body === "object" &&
      body !== null &&
      typeof (body as { code?: unknown }).code === "string"
        ? (body as { code: string }).code
        : String(response.status);
    if (name === "claim_report_emails" && code === "42501")
      throw new SenderAuthorizationError();
    throw new SenderDatabaseError(
      /^[0-9A-Z]{5}$/.test(code) ? code : String(response.status),
    );
  }

  return {
    async claim(runToken, maxCount) {
      return parseClaimRows(
        await rpc("claim_report_emails", { run_token: runToken, max_count: maxCount }),
      );
    },
    async prepare(deliveryId, leaseToken, requestSha256, unsubscribeTokenHash) {
      if (!hex32.test(requestSha256) || !hex32.test(unsubscribeTokenHash))
        throw new Error("Hashes must be SHA-256 hex");
      const result = await rpc("prepare_report_email", {
        delivery_id: deliveryId,
        lease_token: leaseToken,
        request_sha256: `\\x${requestSha256}`,
        unsubscribe_token_hash: `\\x${unsubscribeTokenHash}`,
      });
      if (typeof result !== "boolean") throw new SenderDatabaseError("invalid_response");
      return result;
    },
    async complete(deliveryId, leaseToken, outcome, providerMessageId) {
      const result = await rpc("complete_report_email", {
        delivery_id: deliveryId,
        lease_token: leaseToken,
        outcome,
        provider_message_id: providerMessageId ?? null,
      });
      if (typeof result !== "boolean") throw new SenderDatabaseError("invalid_response");
      return result;
    },
  };
}
