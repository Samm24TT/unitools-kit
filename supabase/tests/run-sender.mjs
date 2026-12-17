// Integration checks for the weekly email sender against the real delivery
// functions, in a disposable local database container with all migrations
// applied. Runs the TypeScript sender unchanged (Node type stripping) with the
// fictional provider and a controlled clock, so retries, lease expiry and
// idempotency windows can be exercised deterministically. Every fixture is
// fictional and is deleted at the end.
//
//   UNITOOLS_TEST_DB_CONTAINER=<container> node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON supabase/tests/run-sender.mjs
//
// Refuses to run without a container, or against one that publishes ports.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import console from "node:console";
import { createHash, randomUUID } from "node:crypto";
import process from "node:process";
import { URL } from "node:url";
import {
  parseClaimRows,
  SenderAuthorizationError,
  SenderDatabaseError,
} from "../../src/lib/email-sender/database.ts";
import { runLiveSender } from "../../src/lib/email-sender/sender.ts";
import { importUnsubscribeKey } from "../../src/lib/email-sender/unsubscribe.ts";
import { createFictionalProvider } from "../../tests/fixtures/fictional-email-provider.ts";

const container = process.env.UNITOOLS_TEST_DB_CONTAINER;
assert.ok(container, "Set UNITOOLS_TEST_DB_CONTAINER to a disposable container");
assert.match(container, /^[a-z0-9][a-z0-9_.-]{0,62}$/);
const ports = spawnSync("docker", ["port", container], { encoding: "utf8" });
assert.equal(ports.status, 0, "Container port listing could not be read");
assert.equal(ports.stdout.trim(), "", "Refusing a container that publishes ports");

const psql = [
  "exec",
  "-i",
  container,
  "psql",
  "-U",
  "postgres",
  "-d",
  "postgres",
  "-X",
  "-qAt",
  "-v",
  "ON_ERROR_STOP=1",
  "-v",
  "VERBOSITY=sqlstate",
];

/** Runs SQL in its own session, asynchronously, so senders can overlap. */
function sql(text) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", psql, { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (err += chunk));
    child.once("error", reject);
    child.once("close", (status) =>
      status === 0
        ? resolve(out.trim())
        : reject(Object.assign(new Error(err.trim()), { stderr: err })),
    );
    child.stdin.end(text);
  });
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex = /^[0-9a-f]+$/;
const lit = (value, pattern) => {
  assert.match(value, pattern);
  return `'${value}'`;
};

/**
 * The sender database contract over the internal *_at functions, at the
 * instant `clock.at`. Same functions the service_role entry points wrap.
 */
function database(clock, hooks = {}) {
  const at = () => `${lit(clock.at, /^[0-9T:+. -]+$/)}::timestamptz`;
  return {
    async claim(runToken, maxCount) {
      assert.ok(Number.isInteger(maxCount));
      try {
        const rows = await sql(
          `select coalesce(json_agg(c), '[]') from unitools_private.claim_report_emails_at(${lit(runToken, hex)}, ${maxCount}, ${at()}) c;`,
        );
        return parseClaimRows(JSON.parse(rows));
      } catch (error) {
        if (/\b42501\b/.test(error.stderr ?? "")) throw new SenderAuthorizationError();
        throw error;
      }
    },
    async prepare(id, lease, request, unsubscribe) {
      await hooks.beforePrepare?.(id);
      const result = await sql(
        `select unitools_private.prepare_report_email_at(${lit(id, uuid)}, ${lit(lease, uuid)},
          decode(${lit(request, hex)}, 'hex'), decode(${lit(unsubscribe, hex)}, 'hex'), ${at()});`,
      );
      return result === "t";
    },
    async complete(id, lease, outcome, messageId) {
      const message =
        messageId === undefined ? "null" : lit(messageId, /^[a-z0-9-]{1,128}$/);
      const result = await sql(
        `select unitools_private.complete_report_email_at(${lit(id, uuid)}, ${lit(lease, uuid)},
          ${lit(outcome, /^[a-z_]+$/)}, ${message}, ${at()});`,
      );
      return result === "t";
    },
  };
}

const noWait = { now: () => 0, sleep: async () => {} };
const key = await importUnsubscribeKey(new Uint8Array(32).fill(42));
const settings = {
  appUrl: "https://app.example.test/",
  from: "UniTools Kit <reports@example.test>",
  batchSize: 2,
  unsubscribeKey: key,
  minIntervalMs: 0,
  budgetMs: 60_000,
};
const issue = (at) =>
  sql(
    `select unitools_private.issue_report_email_run(${lit(at, /^[0-9T:+. -]+$/)}::timestamptz);`,
  );
const row = async (owner, columns = "status || ':' || coalesce(status_reason, '')") =>
  sql(
    `select ${columns} from public.email_deliveries where owner_id = ${lit(owner, uuid)};`,
  );
const sha = (text) => createHash("sha256").update(text, "utf8").digest("hex");

assert.equal(
  await sql("select count(*) from public.email_deliveries;"),
  "0",
  "Run on a database without delivery records",
);

const owners = Array.from({ length: 14 }, () => randomUUID());
const address = (n) => `sender-${n}-${owners[n].slice(0, 8)}@example.test`;
await sql(`begin;
  insert into auth.users (id, email, email_confirmed_at) values
    ${owners.map((id, n) => `(${lit(id, uuid)}, '${address(n)}', now())`).join(",\n    ")};
  update public.profiles set created_at = '2026-10-01 00:00+00', weekly_email_enabled = true
    where user_id in (${owners.map((id) => lit(id, uuid)).join(", ")});
  commit;`);
// Queues the email for owner n's week ending at the given Monday 08:00 (Kuala Lumpur).
const schedule = (n, monday) =>
  sql(
    `select unitools_private.schedule_report_email(${lit(owners[n], uuid)}, '${monday} 08:00+08');`,
  );

try {
  // -------------------------------------------------------------------------
  // Two concurrent senders, one email each, never the same one.
  // -------------------------------------------------------------------------
  for (const n of [0, 1, 2, 3]) assert.match(await schedule(n, "2026-11-16"), uuid);
  const weekA = { at: "2026-11-16 08:05+08" };
  const provider = createFictionalProvider();
  const [tokenA, tokenB] = [await issue(weekA.at), await issue(weekA.at)];
  const results = await Promise.all([
    runLiveSender({
      runToken: tokenA,
      database: database(weekA),
      provider,
      settings,
      clock: noWait,
    }),
    runLiveSender({
      runToken: tokenB,
      database: database(weekA),
      provider,
      settings,
      clock: noWait,
    }),
  ]);
  assert.deepEqual(
    results.map((r) => [r.claimed, r.accepted]),
    [
      [2, 2],
      [2, 2],
    ],
  );
  assert.equal(provider.sent, 4);
  assert.equal(new Set(provider.calls.map((call) => call.idempotencyKey)).size, 4);
  for (const n of [0, 1, 2, 3]) {
    assert.equal(await row(owners[n]), "accepted:");
    const [id, requestHash, messageId] = (
      await row(
        owners[n],
        "id || ',' || encode(request_sha256, 'hex') || ',' || provider_message_id",
      )
    ).split(",");
    const call = provider.calls.find((c) => c.idempotencyKey === id);
    assert.ok(call, "each delivery was sent under its own id");
    assert.equal(
      JSON.parse(call.body).to[0],
      address(n),
      "sent only to the owner's address",
    );
    assert.equal(
      requestHash,
      sha(call.body),
      "the database recorded the hash of the bytes sent",
    );
    assert.equal(messageId, provider.keys.get(id).id);
  }
  console.log("Concurrent senders claimed disjoint emails and each was accepted once.");

  // Run tokens are single use, expire after five minutes and must be issued.
  // A refused token does no queue work at all.
  const queue = () =>
    sql(`select md5(coalesce(string_agg(d::text, '|' order by d.id), ''))
      || ',' || (select count(*) from unitools_private.email_unsubscribe_tokens)
      from public.email_deliveries d;`);
  const queueBefore = await queue();
  for (const token of [tokenA, await issue("2026-11-16 07:55+08"), "ab".repeat(32)])
    await assert.rejects(
      runLiveSender({
        runToken: token,
        database: database(weekA),
        provider,
        settings,
        clock: noWait,
      }),
      SenderAuthorizationError,
    );
  assert.equal(await queue(), queueBefore, "refused tokens changed no delivery");
  console.log("Used, expired and unknown run tokens were refused without queue work.");

  // One-click unsubscribe with the token the sender put in the email.
  const sent = provider.calls.find((call) => JSON.parse(call.body).to[0] === address(0));
  const link = JSON.parse(sent.body).headers["List-Unsubscribe"];
  const token = new URL(link.slice(1, -1)).searchParams.get("token");
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(
    await sql(
      `select count(*) from unitools_private.email_unsubscribe_tokens
        where token_hash = decode('${sha(token)}', 'hex') and owner_id = ${lit(owners[0], uuid)};`,
    ),
    "1",
  );
  assert.equal(
    await sql(
      `select count(*) from public.email_deliveries d where d::text like '%${token}%';`,
    ),
    "0",
    "the raw token is not stored",
  );
  await sql(
    `begin; set local role anon; select public.unsubscribe_report_emails('${token}'); commit;`,
  );
  assert.equal(
    await sql(
      `select string_agg(weekly_email_enabled::text, ',' order by user_id = ${lit(owners[0], uuid)} desc)
        from public.profiles where user_id in (${lit(owners[0], uuid)}, ${lit(owners[1], uuid)});`,
    ),
    "false,true",
    "only the token's owner was unsubscribed",
  );
  console.log("The sender's unsubscribe token turned off only its owner's emails.");

  // -------------------------------------------------------------------------
  // Retries, provider failures and an expired lease, without duplicates.
  // -------------------------------------------------------------------------
  await schedule(4, "2026-11-23");
  const weekB = { at: "2026-11-23 08:05+08" };
  const flaky = createFictionalProvider((_, call) => {
    if (call === 1)
      return { outcome: "uncertain", category: "sent_then_timeout", halt: true };
    if (call === 2)
      return { outcome: "rate_limited", category: "rate_limit_exceeded", halt: true };
    return undefined;
  });
  const run = async () =>
    runLiveSender({
      runToken: await issue(weekB.at),
      database: database(weekB),
      provider: flaky,
      settings,
      clock: noWait,
    });
  assert.equal((await run()).uncertain, 1);
  assert.equal(
    await row(
      owners[4],
      "status || ',' || attempts || ',' || uncertain || ',' || next_attempt_at",
    ),
    "retry_wait,1,true,2026-11-23 00:10:00+00",
  );
  weekB.at = "2026-11-23 08:11+08";
  assert.equal((await run()).retrying, 1);
  assert.equal(
    await row(owners[4], "status || ',' || attempts || ',' || next_attempt_at"),
    "retry_wait,2,2026-11-23 00:26:00+00",
  );
  // A sender claims and then crashes before sending.
  weekB.at = "2026-11-23 08:27+08";
  const [crashed] = await database(weekB).claim(await issue(weekB.at), 1);
  assert.equal(crashed.attempt, 3);
  // After the lease expires another sender retries with the same key and body.
  weekB.at = "2026-11-23 08:33+08";
  assert.equal((await run()).accepted, 1);
  assert.equal(
    await database(weekB).complete(
      crashed.deliveryId,
      crashed.leaseToken,
      "accepted",
      "late",
    ),
    false,
  );
  assert.equal(flaky.calls.length, 3);
  assert.equal(
    new Set(flaky.calls.map((call) => call.body)).size,
    1,
    "every attempt sent identical bytes",
  );
  assert.equal(flaky.sent, 1, "the provider delivered the message once");
  assert.equal(
    await row(
      owners[4],
      "status || ',' || attempts || ',' || uncertain || ',' || provider_message_id",
    ),
    `accepted,4,true,${flaky.keys.get(crashed.deliveryId).id}`,
  );
  console.log(
    "Uncertain, rate-limited and expired-lease attempts converged on one accepted email.",
  );

  // An uncertain send is not retried outside the idempotency window.
  await schedule(5, "2026-11-23");
  const weekC = { at: "2026-11-23 08:40+08" };
  const lost = createFictionalProvider(() => ({
    outcome: "uncertain",
    category: "timeout",
    halt: true,
  }));
  await runLiveSender({
    runToken: await issue(weekC.at),
    database: database(weekC),
    provider: lost,
    settings,
    clock: noWait,
  });
  weekC.at = "2026-11-24 07:45+08";
  const late = await runLiveSender({
    runToken: await issue(weekC.at),
    database: database(weekC),
    provider: lost,
    settings,
    clock: noWait,
  });
  assert.equal(late.claimed, 0);
  assert.equal(lost.calls.length, 1);
  assert.equal(await row(owners[5]), "unconfirmed:window_closed");
  console.log("An uncertain email closed as unconfirmed instead of a late resend.");

  // -------------------------------------------------------------------------
  // Consent withdrawal and recipient changes stop the email before sending.
  // -------------------------------------------------------------------------
  for (const n of [6, 7, 8, 9]) await schedule(n, "2026-11-30");
  const weekD = { at: "2026-11-30 08:05+08" };
  // n=6 opts out before the sender runs; n=8's address changes before the claim.
  await sql(
    `update public.profiles set weekly_email_enabled = false where user_id = ${lit(owners[6], uuid)};`,
  );
  await sql(
    `update auth.users set email = 'changed-8@example.test' where id = ${lit(owners[8], uuid)};`,
  );
  // n=7 opts out and n=9's address changes after the claim, before the pre-send check.
  const racing = database(weekD, {
    async beforePrepare(id) {
      const owner = await sql(
        `select owner_id from public.email_deliveries where id = ${lit(id, uuid)};`,
      );
      if (owner === owners[7])
        await sql(
          `update public.profiles set weekly_email_enabled = false where user_id = ${lit(owner, uuid)};`,
        );
      if (owner === owners[9])
        await sql(
          `update auth.users set email = 'changed-9@example.test' where id = ${lit(owner, uuid)};`,
        );
    },
  });
  const guarded = createFictionalProvider();
  const guardedRun = await runLiveSender({
    runToken: await issue(weekD.at),
    database: racing,
    provider: guarded,
    settings: { ...settings, batchSize: 10 },
    clock: noWait,
  });
  assert.deepEqual(
    [guardedRun.claimed, guardedRun.notSent, guardedRun.accepted],
    [2, 2, 0],
  );
  assert.equal(guarded.calls.length, 0);
  assert.equal(await row(owners[6]), "cancelled:consent_withdrawn");
  assert.equal(await row(owners[7]), "cancelled:consent_withdrawn");
  assert.equal(await row(owners[8]), "cancelled:recipient_changed");
  assert.equal(await row(owners[9]), "cancelled:recipient_changed");
  console.log(
    "Consent withdrawal and address changes before and after the claim prevented sending.",
  );

  // -------------------------------------------------------------------------
  // A rate limit stops the run; the unsent rest stay recoverable.
  // -------------------------------------------------------------------------
  for (const n of [11, 12, 13]) await schedule(n, "2026-12-14");
  const weekF = { at: "2026-12-14 08:05+08" };
  const later = createFictionalProvider((_, call) =>
    call === 1
      ? { outcome: "rate_limited", category: "rate_limit_exceeded", halt: true }
      : undefined,
  );
  const runF = async () =>
    runLiveSender({
      runToken: await issue(weekF.at),
      database: database(weekF),
      provider: later,
      settings: { ...settings, batchSize: 10 },
      clock: noWait,
    });
  const halted = await runF();
  assert.deepEqual(
    [halted.claimed, halted.retrying, halted.deferred, halted.leaseLost, halted.halted],
    [3, 1, 2, 0, true],
  );
  assert.equal(later.calls.length, 1, "only the first email reached the provider");
  const weekFOwners = [11, 12, 13].map((n) => lit(owners[n], uuid)).join(", ");
  // Every email is released at once, certainly not sent, with one claim
  // counted and a short backoff: none waits for a lease to expire, none is
  // marked uncertain, and the two never attempted have no request recorded.
  assert.equal(
    await sql(`select count(*) filter (where status = 'retry_wait' and attempts = 1 and not uncertain
        and lease_token is null and next_attempt_at = '2026-12-14 08:10+08')
      || ',' || count(*) filter (where request_sha256 is null)
      from public.email_deliveries where owner_id in (${weekFOwners});`),
    "3,2",
  );
  weekF.at = "2026-12-14 08:11+08";
  assert.equal((await runF()).accepted, 3);
  assert.equal(later.sent, 3);
  assert.equal(
    later.calls[1].body,
    later.calls[0].body,
    "the limited email was retried unchanged",
  );
  assert.equal(
    await sql(`select string_agg(distinct status || ',' || attempts, ' ')
      from public.email_deliveries where owner_id in (${weekFOwners});`),
    "accepted,2",
  );
  console.log(
    "After a rate limit, deferred emails were released for retry and each sent once.",
  );

  // -------------------------------------------------------------------------
  // A retry whose request changed is never sent.
  // -------------------------------------------------------------------------
  await schedule(10, "2026-12-07");
  const weekE = { at: "2026-12-07 08:05+08" };
  const limited = createFictionalProvider((_, call) =>
    call === 1
      ? { outcome: "rate_limited", category: "rate_limit_exceeded", halt: true }
      : undefined,
  );
  await runLiveSender({
    runToken: await issue(weekE.at),
    database: database(weekE),
    provider: limited,
    settings,
    clock: noWait,
  });
  weekE.at = "2026-12-07 08:11+08";
  const changed = await runLiveSender({
    runToken: await issue(weekE.at),
    database: database(weekE),
    provider: limited,
    settings: { ...settings, from: "Renamed <reports@example.test>" },
    clock: noWait,
  });
  assert.equal(changed.notSent, 1);
  assert.equal(limited.calls.length, 1);
  assert.equal(await row(owners[10]), "failed:request_changed");
  console.log("A changed request was refused before reaching the provider.");

  // Database errors surface as database errors, not authorization failures.
  await assert.rejects(
    database(weekE).prepare(randomUUID(), randomUUID(), "ab".repeat(16), "cd".repeat(32)),
    (error) => /\b22023\b/.test(error.stderr) && !(error instanceof SenderDatabaseError),
  );
} finally {
  await sql(
    `delete from auth.users where id in (${owners.map((id) => lit(id, uuid)).join(", ")});`,
  );
}
assert.equal(await sql(`select count(*) from public.email_deliveries;`), "0");
assert.equal(
  await sql(`select count(*) from unitools_private.email_unsubscribe_tokens;`),
  "0",
);
console.log("Sender integration checks passed; fictional fixtures removed.");
