import type {
  EmailProvider,
  ProviderRequest,
  ProviderResult,
} from "../../src/lib/email-sender/providers.ts";

/**
 * A fictional email provider for automated tests. It never touches the
 * network. Like Resend, it keeps each idempotency key: the same key with the
 * same body returns the original message id without sending again, and the
 * same key with a different body is an idempotency mismatch. `sent` counts
 * messages that would actually have been delivered, so tests can prove that
 * retries never duplicate an email.
 *
 * `script` may override the result of a call (by call number, from 1), for
 * example to simulate rate limits, outages or concurrent requests.
 */
export function createFictionalProvider(
  script: (
    request: ProviderRequest,
    call: number,
  ) => ProviderResult | "throw" | undefined = () => undefined,
) {
  const keys = new Map<string, { body: string; id: string }>();
  // Message ids are unique across instances, as provider ids are in the database.
  const instance = crypto.randomUUID().slice(0, 8);
  const calls: ProviderRequest[] = [];
  let sent = 0;
  const provider: EmailProvider & {
    calls: ProviderRequest[];
    readonly sent: number;
    keys: typeof keys;
  } = {
    name: "fictional",
    calls,
    keys,
    get sent() {
      return sent;
    },
    async send(request) {
      calls.push(request);
      const override = script(request, calls.length);
      if (override === "throw") throw new Error("fictional provider failure");
      if (override) {
        // An uncertain outcome may still have sent the message.
        if (override.outcome === "uncertain" && override.category === "sent_then_timeout")
          remember(request);
        return override;
      }
      const known = keys.get(request.idempotencyKey);
      if (known && known.body !== request.body)
        return {
          outcome: "idempotency_mismatch",
          category: "invalid_idempotent_request",
          halt: false,
        };
      const id = known ? known.id : remember(request);
      return { outcome: "accepted", messageId: id, category: "accepted", halt: false };
    },
  };
  function remember(request: ProviderRequest) {
    const existing = keys.get(request.idempotencyKey);
    if (existing) return existing.id;
    sent += 1;
    const id = `fictional-${instance}-${sent}`;
    keys.set(request.idempotencyKey, { body: request.body, id });
    return id;
  }
  return provider;
}
