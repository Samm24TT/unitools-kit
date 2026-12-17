import { trustedUrl } from "../report-email.ts";
import {
  createRestSenderDatabase,
  SenderAuthorizationError,
  SenderDatabaseError,
  type SenderDatabase,
} from "./database.ts";
import {
  createDryRunProvider,
  createResendProvider,
  type EmailProvider,
} from "./providers.ts";
import {
  runDrySender,
  runLiveSender,
  systemClock,
  type SenderClock,
  type SenderLog,
  type SenderSettings,
} from "./sender.ts";
import { importUnsubscribeKey, parseUnsubscribeSecret } from "./unsubscribe.ts";

/**
 * HTTP entry point of the send-report-emails Edge Function.
 *
 * Configuration (Edge Function secrets; placeholders only in the repository):
 *
 * - EMAIL_SENDER_MODE: "dry-run" (the default when unset) or "live".
 * - EMAIL_PROVIDER: "resend". Required in live mode; there is no default
 *   provider, so the Resend adapter stays disabled unless both are set.
 * - RESEND_API_KEY: the sending-only Resend key. Live mode only.
 * - EMAIL_FROM: the sender address on the verified sending domain.
 * - APP_URL: the application origin used for links.
 * - EMAIL_UNSUBSCRIBE_SECRET: unpadded base64url of 32 random bytes.
 * - EMAIL_BATCH_SIZE: 1 to 25, default 10.
 * - SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY: provided by the platform.
 *   Live mode only; the dry run never reads them.
 *
 * Requests: POST with the JSON body {"run_token": "<64 hex characters>"} and
 * nothing else. Callers cannot name recipients, accounts, reports, content,
 * batch sizes or modes. In live mode the database consumes the token; an
 * invalid, expired or used token is refused with 401 before any work. A dry
 * run cannot consume a token without claiming genuine deliveries, so it checks
 * only the token's shape, and its response reveals nothing but counts.
 */

export type SenderEnvironment = Record<string, string | undefined>;

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

export type SenderConfig =
  | {
      mode: "dry-run";
      appUrl: string;
      from: string;
      unsubscribeSecret: Uint8Array<ArrayBuffer> | null;
    }
  | {
      mode: "live";
      appUrl: string;
      from: string;
      unsubscribeSecret: Uint8Array<ArrayBuffer>;
      batchSize: number;
      resendApiKey: string;
      supabaseUrl: string;
      serviceRoleKey: string;
    };

/** Names the setting at fault, never its value. */
export class SenderConfigError extends Error {
  readonly field: string;
  constructor(field: string) {
    super(`Sender configuration is invalid: ${field}`);
    this.name = "SenderConfigError";
    this.field = field;
  }
}

// A display name and an address, or a bare address, without line breaks.
const fromPattern =
  /^(?:[^<>\r\n"]{1,64} <[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)$/;
const dryRunDefaults = {
  appUrl: "https://unitools.example/",
  from: "UniTools Kit <reports@unitools.example>",
};

function origin(value: string | undefined) {
  const url = value === undefined ? null : trustedUrl(value.trim());
  return url && url.pathname === "/" && !url.search ? url.origin + "/" : null;
}

/** Reads the configuration, failing closed. Unset mode means dry run. */
export function readSenderConfig(env: SenderEnvironment): SenderConfig {
  const mode = env.EMAIL_SENDER_MODE?.trim() || "dry-run";
  if (mode === "dry-run") {
    const appUrl = env.APP_URL ? origin(env.APP_URL) : dryRunDefaults.appUrl;
    if (!appUrl) throw new SenderConfigError("APP_URL");
    const from = env.EMAIL_FROM?.trim() || dryRunDefaults.from;
    if (!fromPattern.test(from)) throw new SenderConfigError("EMAIL_FROM");
    const secret = env.EMAIL_UNSUBSCRIBE_SECRET
      ? parseUnsubscribeSecret(env.EMAIL_UNSUBSCRIBE_SECRET)
      : null;
    if (env.EMAIL_UNSUBSCRIBE_SECRET && !secret)
      throw new SenderConfigError("EMAIL_UNSUBSCRIBE_SECRET");
    return { mode, appUrl, from, unsubscribeSecret: secret };
  }
  if (mode !== "live") throw new SenderConfigError("EMAIL_SENDER_MODE");
  if (env.EMAIL_PROVIDER?.trim() !== "resend")
    throw new SenderConfigError("EMAIL_PROVIDER");
  const appUrl = origin(env.APP_URL);
  if (!appUrl || !appUrl.startsWith("https:")) throw new SenderConfigError("APP_URL");
  const from = env.EMAIL_FROM?.trim() ?? "";
  if (!fromPattern.test(from)) throw new SenderConfigError("EMAIL_FROM");
  const unsubscribeSecret = parseUnsubscribeSecret(env.EMAIL_UNSUBSCRIBE_SECRET);
  if (!unsubscribeSecret) throw new SenderConfigError("EMAIL_UNSUBSCRIBE_SECRET");
  const batchText = env.EMAIL_BATCH_SIZE?.trim() || "10";
  const batchSize = /^\d{1,2}$/.test(batchText) ? Number(batchText) : NaN;
  if (!(batchSize >= 1 && batchSize <= 25))
    throw new SenderConfigError("EMAIL_BATCH_SIZE");
  const resendApiKey = env.RESEND_API_KEY?.trim() ?? "";
  if (!/^re_[A-Za-z0-9_]{8,}$/.test(resendApiKey))
    throw new SenderConfigError("RESEND_API_KEY");
  const supabase = URL.parse(env.SUPABASE_URL?.trim() ?? "");
  if (
    !supabase ||
    !["https:", "http:"].includes(supabase.protocol) ||
    supabase.username ||
    supabase.password
  )
    throw new SenderConfigError("SUPABASE_URL");
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  if (serviceRoleKey.length < 20)
    throw new SenderConfigError("SUPABASE_SERVICE_ROLE_KEY");
  return {
    mode,
    appUrl,
    from,
    unsubscribeSecret,
    batchSize,
    resendApiKey,
    supabaseUrl: supabase.origin,
    serviceRoleKey,
  };
}

/** The scheduler's run token: 32 random hex bytes from issue_report_email_run. */
export const runTokenPattern = /^[0-9a-f]{64}$/;
const maxBodyBytes = 512;

function json(
  status: number,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}

/** Returns the run token, or a refusal. Accepts exactly {"run_token": string}. */
async function readRunToken(request: Request): Promise<string | Response> {
  if (request.method !== "POST")
    return json(405, { error: "method_not_allowed" }, { Allow: "POST" });
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json\s*(;|$)/i.test(type))
    return json(415, { error: "unsupported_media_type" });
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBodyBytes)
    return json(413, { error: "too_large" });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { error: "invalid_body" });
  }
  if (
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body) ||
    Object.keys(body).join() !== "run_token" ||
    typeof (body as { run_token: unknown }).run_token !== "string"
  )
    return json(400, { error: "invalid_body" });
  const token = (body as { run_token: string }).run_token;
  if (!runTokenPattern.test(token)) return json(401, { error: "unauthorized" });
  return token;
}

export type SenderDependencies = {
  fetch?: Fetch;
  clock?: SenderClock;
  log?: SenderLog;
  /** Tests only: replace the database or provider used in live mode. */
  database?: SenderDatabase;
  provider?: EmailProvider;
};

const defaultLog: SenderLog = (event) => console.log(JSON.stringify(event));

export async function handleSenderRequest(
  request: Request,
  env: SenderEnvironment,
  dependencies: SenderDependencies = {},
): Promise<Response> {
  const log = dependencies.log ?? defaultLog;
  const token = await readRunToken(request);
  if (token instanceof Response) {
    if (token.status === 401)
      log({ event: "report_email_run_refused", reason: "token_format" });
    return token;
  }

  let config: SenderConfig;
  try {
    config = readSenderConfig(env);
  } catch (error) {
    log({
      event: "report_email_config_invalid",
      field: error instanceof SenderConfigError ? error.field : "unknown",
    });
    return json(500, { error: "sender_misconfigured" });
  }

  if (config.mode === "dry-run") {
    const secret = config.unsubscribeSecret ?? crypto.getRandomValues(new Uint8Array(32));
    const summary = await runDrySender({
      provider: createDryRunProvider(),
      settings: {
        appUrl: config.appUrl,
        from: config.from,
        unsubscribeKey: await importUnsubscribeKey(secret),
      },
      log,
    });
    return json(200, summary);
  }

  const fetcher = dependencies.fetch ?? ((input, init) => fetch(input, init));
  const settings: SenderSettings = {
    appUrl: config.appUrl,
    from: config.from,
    batchSize: config.batchSize,
    unsubscribeKey: await importUnsubscribeKey(config.unsubscribeSecret),
    minIntervalMs: 250,
    budgetMs: 90_000,
  };
  try {
    const summary = await runLiveSender({
      runToken: token,
      database:
        dependencies.database ??
        createRestSenderDatabase({
          url: config.supabaseUrl,
          serviceRoleKey: config.serviceRoleKey,
          fetch: fetcher,
        }),
      provider:
        dependencies.provider ??
        createResendProvider({ apiKey: config.resendApiKey, fetch: fetcher }),
      settings,
      clock: dependencies.clock ?? systemClock,
      log,
    });
    return json(200, summary);
  } catch (error) {
    if (error instanceof SenderAuthorizationError) {
      log({ event: "report_email_run_refused", reason: "token_rejected" });
      return json(401, { error: "unauthorized" });
    }
    log({
      event: "report_email_run_failed",
      code: error instanceof SenderDatabaseError ? error.code : "unexpected",
    });
    return json(503, { error: "sender_unavailable" });
  }
}
