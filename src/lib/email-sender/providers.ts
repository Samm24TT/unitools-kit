/**
 * Email providers for the weekly report sender.
 *
 * A provider receives one fully built request and reports what happened in
 * the database's outcome vocabulary (complete_report_email). Providers never
 * choose recipients or content: the sender builds the exact request body,
 * whose SHA-256 the database records on the first attempt and requires on
 * every retry, and the provider sends those bytes unchanged.
 */

export type DeliveryOutcome =
  | "accepted"
  | "rejected"
  | "idempotency_mismatch"
  | "rate_limited"
  | "concurrent_request"
  | "uncertain";

export type EmailMessage = {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
};

/** One provider call. body is the exact JSON text sent on every attempt. */
export type ProviderRequest = {
  idempotencyKey: string;
  body: string;
};

export type ProviderResult = {
  outcome: DeliveryOutcome;
  /** The provider's message id, present only when accepted. */
  messageId?: string;
  /**
   * A short, fixed label for operational logs, such as "rate_limit_exceeded"
   * or "timeout". Never contains addresses, tokens or provider message text.
   */
  category: string;
  /**
   * Stop starting new sends in this run: the provider is limiting us, is
   * misconfigured, or may be unavailable. Remaining claims are deferred.
   */
  halt: boolean;
};

export interface EmailProvider {
  readonly name: "resend" | "dry-run" | "fictional";
  send(request: ProviderRequest): Promise<ProviderResult>;
}

/**
 * Builds the provider request in a fixed key order, so identical inputs give
 * byte-identical bodies on every attempt. The idempotency key is the delivery
 * id, which never changes for one email.
 */
export function buildProviderRequest(
  message: EmailMessage,
  idempotencyKey: string,
): ProviderRequest {
  if (!/^[0-9a-f-]{36}$/.test(idempotencyKey)) throw new Error("Invalid idempotency key");
  const headers: Record<string, string> = {};
  for (const name of Object.keys(message.headers).sort())
    headers[name] = message.headers[name];
  const body = JSON.stringify({
    from: message.from,
    to: [message.to],
    subject: message.subject,
    html: message.html,
    text: message.text,
    headers,
  });
  return { idempotencyKey, body };
}

const messageIdPattern = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * Maps a Resend response to a delivery outcome.
 *
 * - 2xx with a message id: accepted, which is not delivery. Delivery and
 *   bounces arrive later as provider events.
 * - 409 invalid_idempotent_request: this key was used with a different body.
 *   Never retried.
 * - 409 concurrent_idempotent_requests: a request with this key is still in
 *   progress, so the message may be sent. Retried shortly with the same key.
 * - 429 (rate or quota limits): rejected before sending. Retried with backoff;
 *   the run stops starting new sends.
 * - 401, 403, 404, 405: a key, domain, quota or endpoint problem that affects
 *   every message. Treated as not sent and retried later; the run stops.
 * - Other 4xx: a definitive rejection of this message. Never retried.
 * - 5xx, any other 409, or a 2xx without a usable id: the message may have
 *   been sent. Retried only inside the idempotency window; the run stops.
 */
export function classifyResendResponse(status: number, body: unknown): ProviderResult {
  const fields =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const name = typeof fields.name === "string" ? fields.name : "";
  if (status >= 200 && status < 300) {
    const id = fields.id;
    if (typeof id === "string" && messageIdPattern.test(id))
      return { outcome: "accepted", messageId: id, category: "accepted", halt: false };
    return { outcome: "uncertain", category: "accepted_without_id", halt: true };
  }
  if (status === 409 && name === "invalid_idempotent_request")
    return { outcome: "idempotency_mismatch", category: name, halt: false };
  if (status === 409 && name === "concurrent_idempotent_requests")
    return { outcome: "concurrent_request", category: name, halt: false };
  if (status === 429)
    return {
      outcome: "rate_limited",
      category: safeName(name, "rate_limited"),
      halt: true,
    };
  if ([401, 403, 404, 405].includes(status))
    return {
      outcome: "rate_limited",
      category: `provider_unavailable_${status}`,
      halt: true,
    };
  if (status >= 400 && status < 500 && status !== 409)
    return {
      outcome: "rejected",
      category: safeName(name, `rejected_${status}`),
      halt: false,
    };
  return { outcome: "uncertain", category: `uncertain_${status}`, halt: true };
}

// Provider error names are fixed identifiers; anything else is not logged.
function safeName(name: string, fallback: string) {
  return /^[a-z_]{1,64}$/.test(name) ? name : fallback;
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

export const resendEndpoint = "https://api.resend.com/emails";

/**
 * The Resend adapter. Constructed only when the sender runs in live mode with
 * EMAIL_PROVIDER=resend; it is never the default. A timeout or network
 * failure is uncertain, because the request may have reached Resend.
 */
export function createResendProvider(options: {
  apiKey: string;
  fetch: Fetch;
  timeoutMs?: number;
}): EmailProvider {
  if (!/^re_[A-Za-z0-9_]{8,}$/.test(options.apiKey))
    throw new Error("Invalid Resend API key format");
  const timeoutMs = options.timeoutMs ?? 10_000;
  return {
    name: "resend",
    async send(request) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await options.fetch(resendEndpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${options.apiKey}`,
            "Content-Type": "application/json",
            "Idempotency-Key": request.idempotencyKey,
          },
          body: request.body,
          signal: controller.signal,
          redirect: "error",
        });
        const body: unknown = await response.json().catch(() => null);
        return classifyResendResponse(response.status, body);
      } catch {
        return {
          outcome: "uncertain",
          category: controller.signal.aborted ? "timeout" : "network_error",
          halt: true,
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/**
 * The default provider. It has no network access: it validates the request
 * and counts it. The dry-run sender never claims, prepares or completes
 * genuine deliveries, so this provider's results are never recorded.
 */
export function createDryRunProvider(): EmailProvider & { readonly requests: number } {
  let requests = 0;
  return {
    name: "dry-run",
    get requests() {
      return requests;
    },
    async send(request) {
      JSON.parse(request.body);
      requests += 1;
      return {
        outcome: "accepted",
        messageId: `dry-run-${requests}`,
        category: "dry_run",
        halt: false,
      };
    },
  };
}
