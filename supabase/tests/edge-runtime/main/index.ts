// Test-only main service (index.ts, as the runtime requires) for the Supabase Edge runtime image, used by
// supabase/tests/run-sender-runtime.mjs. Like the platform, it runs the
// function in a fresh user worker that sees only the forwarded secrets, with
// hosted-style CPU, memory and wall-clock limits.

export {};

declare const Deno: {
  env: { toObject(): Record<string, string> };
  serve(handler: (request: Request) => Response | Promise<Response>): unknown;
};
declare const EdgeRuntime: {
  userWorkers: {
    create(
      options: Record<string, unknown>,
    ): Promise<{ fetch(request: Request): Promise<Response> }>;
  };
};

const forwarded = new Set([
  "EMAIL_SENDER_MODE",
  "EMAIL_PROVIDER",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "APP_URL",
  "EMAIL_UNSUBSCRIBE_SECRET",
  "EMAIL_BATCH_SIZE",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
]);

Deno.serve(async (request) => {
  const worker = await EdgeRuntime.userWorkers.create({
    servicePath: "/repo/supabase/functions/send-report-emails",
    memoryLimitMb: 256,
    workerTimeoutMs: 150_000,
    cpuTimeSoftLimitMs: 1_000,
    cpuTimeHardLimitMs: 2_000,
    noModuleCache: true,
    forceCreate: true,
    netAccessDisabled: false,
    envVars: Object.entries(Deno.env.toObject()).filter(([name]) => forwarded.has(name)),
  });
  return worker.fetch(request);
});
