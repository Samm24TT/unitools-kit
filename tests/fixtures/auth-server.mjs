import { Buffer } from "node:buffer";
import { createServer } from "node:http";
import { URL } from "node:url";
import { randomUUID } from "node:crypto";

const user = {
  id: "26135c3a-208d-4441-ac4c-1194d6faeb30",
  aud: "authenticated",
  role: "authenticated",
  email: "fictional@example.com",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = (exp, claims = {}) =>
  [
    encode({ alg: "HS256", typ: "JWT" }),
    encode({ sub: user.id, exp, aud: "authenticated", ...claims }),
    "ZmljdGlvbmFs",
  ].join(".");
// The Auth service records how each session was signed in, with the instant,
// in the token's signed amr claim. Verifying any emailed link or code (verifyOtp)
// records "otp", whether it was an invitation, a recovery or a magic link.
const amr = (method) => [{ method, timestamp: Math.floor(Date.now() / 1000) }];
const current = () =>
  token(4102444800, {
    session_id: "fixture-session-main",
    email: user.email,
    amr: [{ method: "password", timestamp: 1767225600 }],
  });

// Accounts and sessions for invitation and recovery. The data accounts above
// belong to the main student, whose token alone reaches the Data API; the other
// accounts only exercise the Auth endpoints.
const mainPassword = "fixture-password";
const accounts = new Map();
// Live sessions, which server-side endpoints require, and every access token
// ever issued. Like a real access token, an issued one still verifies after its
// session ends, until it expires; only the session behind it is gone.
const sessions = new Map();
const issued = new Map();
const links = new Map();
const authState = {};
const resetAuth = () => {
  accounts.clear();
  accounts.set(user.email, { user, password: mainPassword });
  for (const [email, id, password] of [
    ["invitee@example.com", "0000b001-0000-4000-8000-000000000001", null],
    [
      "member@example.com",
      "0000b001-0000-4000-8000-000000000002",
      "old-fixture-password",
    ],
  ])
    accounts.set(email, { user: { ...user, id, email }, password });
  sessions.clear();
  issued.clear();
  sessions.set(current(), accounts.get(user.email));
  issued.set(current(), accounts.get(user.email));
  links.clear();
  Object.assign(authState, {
    verifyCalls: 0,
    recoverRequests: [],
    passwordChanges: [],
    signOuts: [],
    recoverMode: "ok",
    refreshMode: "ok",
  });
};
resetAuth();
// A session for an account, as the Auth service issues one after sign-in or a
// verified email link. The main student keeps one fixed token.
function issueSession(account, method = "password") {
  const accessToken =
    account.user.id === user.id
      ? current()
      : token(4102444800, {
          sub: account.user.id,
          session_id: randomUUID(),
          email: account.user.email,
          amr: amr(method),
        });
  sessions.set(accessToken, account);
  issued.set(accessToken, account);
  return {
    access_token: accessToken,
    expires_in: 3600,
    refresh_token: "fixture-refresh",
    token_type: "bearer",
    user: account.user,
  };
}
const tasks = new Map();
// A subject owned by another fictional account. Row-level security hides it,
// and same-owner foreign keys reject task references to it.
const foreignSubject = {
  id: "5ab1ec70-0000-4000-8000-0000000000f0",
  owner_id: "9d7c0000-0000-4000-8000-0000000000b2",
  name: "Fictional foreign subject",
};
const subjects = new Map([[foreignSubject.id, foreignSubject]]);
const owned = (id) => subjects.get(id)?.owner_id === user.id;
const validName = (name) =>
  typeof name === "string" &&
  name === name.trim() &&
  [...name].length >= 1 &&
  [...name].length <= 120;
// Planner events, including one owned by another fictional account that RLS hides.
const foreignEvent = {
  id: "5ab1ec70-0000-4000-8000-0000000000e0",
  owner_id: foreignSubject.owner_id,
  kind: "class",
  title: "Fictional foreign event",
  description: null,
  subject_id: null,
  starts_at: "2026-12-15T01:00:00.000Z",
  ends_at: "2026-12-15T02:00:00.000Z",
  revision: 1,
  series_id: null,
  series_index: null,
  series_starts_at: null,
  series_ends_at: null,
};
const events = new Map([[foreignEvent.id, foreignEvent]]);
const editable = ["kind", "title", "description", "subject_id", "starts_at", "ends_at"];
// Mirrors the planner_events check constraints and same-owner subject key.
function eventProblem(row) {
  if (row.subject_id && !owned(row.subject_id)) return "23503";
  const start = Date.parse(row.starts_at);
  const end = Date.parse(row.ends_at);
  const valid =
    ["class", "study", "other"].includes(row.kind) &&
    typeof row.title === "string" &&
    [...row.title].length >= 1 &&
    [...row.title].length <= 200 &&
    !/^\s|\s$/.test(row.title) &&
    (row.description === null || [...row.description].length <= 4000) &&
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    end > start &&
    end - start <= 168 * 3600000;
  return valid ? null : "23514";
}
const noSeries = {
  series_id: null,
  series_index: null,
  series_starts_at: null,
  series_ends_at: null,
};
const eventProblems = (rows) => rows.map(eventProblem).find(Boolean);
/** The events at their expected revisions, or null if any differs. */
const seriesMatch = (series, items) => {
  const rows = items.map(({ id, revision }) => {
    const row = events.get(id);
    const matches =
      row?.owner_id === user.id && row.series_id === series && row.revision === revision;
    return matches ? row : null;
  });
  return rows.every(Boolean) ? rows : null;
};
/**
 * The series functions of the database: every event or none, at most 26, and
 * each series once. Row-level security limits them to the signed-in student.
 */
const seriesFunctions = {
  create_planner_series({ new_series_id: series, occurrences }) {
    if (!(occurrences.length >= 2 && occurrences.length <= 26))
      return [400, { code: "22023" }];
    const own = [...events.values()].filter((row) => row.owner_id === user.id);
    if (own.some((row) => row.series_id === series)) return [409, { code: "23505" }];
    const problem = eventProblems(occurrences);
    if (problem) return [400, { code: problem }];
    for (const [position, occurrence] of occurrences.entries()) {
      const id = randomUUID();
      events.set(id, {
        ...occurrence,
        id,
        owner_id: user.id,
        revision: 1,
        series_id: series,
        series_index: position + 1,
        series_starts_at: occurrence.starts_at,
        series_ends_at: occurrence.ends_at,
      });
    }
    return [200, occurrences.length];
  },
  update_planner_series({ target_series_id: series, changes }) {
    const rows = seriesMatch(series, changes);
    if (!rows) return [409, { code: "PT409" }];
    const problem = eventProblems(changes);
    if (problem) return [400, { code: problem }];
    for (const [position, row] of rows.entries()) {
      const next = { ...row, ...changes[position], revision: row.revision };
      if (Object.keys(changes[position]).some((key) => next[key] !== row[key]))
        next.revision += 1;
      events.set(row.id, next);
    }
    return [200, rows.length];
  },
  remove_planner_series({ target_series_id: series, targets }) {
    const rows = seriesMatch(series, targets);
    if (!rows) return [409, { code: "PT409" }];
    for (const { id } of rows) events.delete(id);
    return [200, rows.length];
  },
};
// Applies the PostgREST filters the application uses: eq, in, gt, gte, lt and is.null.
function filtered(rows, params) {
  return rows.filter((row) =>
    [...params].every(([column, filter]) => {
      if (["select", "order", "limit", "offset"].includes(column)) return true;
      const [operator, ...rest] = filter.split(".");
      const value = rest.join(".");
      const actual = row[column];
      if (operator === "is") return value === "null" ? actual === null : true;
      if (actual === null || actual === undefined) return false;
      const compare = column.endsWith("_at")
        ? Date.parse(actual) - Date.parse(value)
        : String(actual).localeCompare(value);
      if (operator === "eq") return String(actual) === value;
      if (operator === "in")
        return value.slice(1, -1).split(",").includes(String(actual));
      if (operator === "gt") return compare > 0;
      if (operator === "gte") return compare >= 0;
      if (operator === "lt") return compare < 0;
      return true;
    }),
  );
}
// Weekly reports, scripted in the get_my_report contract (metrics version 1).
// The database computes every period and metric; the fixture only returns
// fixed fictional responses so the interface can be exercised without one.
// Kuala Lumpur has a fixed UTC+8 offset, so local midnights are simple here.
const hourMs = 3600000;
const dayMs = 24 * hourMs;
const klMondayStart = (ms) => {
  const local = ms + 8 * hourMs;
  const midnight = local - (local % dayMs);
  return midnight - ((new Date(midnight).getUTCDay() + 6) % 7) * dayMs - 8 * hourMs;
};
const pgTime = (ms) => new Date(ms).toISOString().replace(".000Z", "+00:00");
const klDate = (ms) => new Date(ms + 8 * hourMs).toISOString().slice(0, 10);
const algebra = "5ab1ec70-0000-4000-8000-0000000000a1";
const removedSubject = "5ab1ec70-0000-4000-8000-0000000000a2";
const group = (kind, values) => ({
  subject: kind,
  subject_id:
    kind === "available" ? algebra : kind === "unavailable" ? removedSubject : null,
  name: kind === "available" ? "Fictional Algebra" : null,
  ...values,
});
// Daily buckets are local days clipped to the period.
function buckets(start, end, counts) {
  const days = [];
  for (let at = start, i = 0; at < end; i++) {
    const nextMidnight = (Math.floor((at + 8 * hourMs) / dayMs) + 1) * dayMs - 8 * hourMs;
    const next = Math.min(nextMidnight, end);
    days.push({
      date: klDate(at),
      starts_at: pgTime(at),
      ends_at: pgTime(next),
      completed: counts[i] ?? 0,
    });
    at = next;
  }
  return days;
}
// The account's periods: an irregular 160-hour first period starting at a
// Monday 08:00, a finalized week and the current week. Earlier instants
// precede the account and later ones are in the future.
// Simulated database clock for boundary tests: an offset from real time, an
// optional fixed boundary for the current period, and an optional account
// creation instant. The default is real time with Kuala Lumpur weeks.
const reportClock = { offset: 0, boundary: null, createdAt: null };
const databaseNow = () => Date.now() + reportClock.offset;
function setReportClock(mode) {
  const minute = 60000;
  const boundary = Date.now() + 10 * minute;
  const modes = {
    normal: { offset: 0, boundary: null, createdAt: null },
    // The database clock has passed a boundary the application has not.
    "database-ahead": { offset: 30 * minute, boundary, createdAt: null },
    // As above, for an account created one minute after the boundary.
    "new-account": { offset: 30 * minute, boundary, createdAt: boundary + minute },
    // The application clock is ahead of the database by more than a second.
    "database-behind": { offset: -30000, boundary: null, createdAt: null },
  };
  if (!(mode in modes)) return false;
  Object.assign(reportClock, modes[mode]);
  storedReports.clear();
  return true;
}
function reportPeriods(now = databaseNow()) {
  const current = reportClock.boundary ?? klMondayStart(now);
  const previous = current - 168 * hourMs;
  const first = previous - 160 * hourMs;
  return [
    {
      start: first,
      end: previous,
      metrics: {
        completed_activity: 0,
        due: 0,
        due_completed: 0,
        due_on_time: 0,
        completion_rate: null,
        on_time_rate: null,
        overdue_at_cutoff: 0,
        daily_activity: buckets(first, previous, []),
        subject_activity: [],
        subject_due_progress: [],
      },
    },
    {
      start: previous,
      end: current,
      metrics: {
        completed_activity: 5,
        due: 6,
        due_completed: 4,
        due_on_time: 3,
        completion_rate: 0.6667,
        on_time_rate: 0.5,
        overdue_at_cutoff: 2,
        daily_activity: buckets(previous, current, [1, 0, 2, 1, 0, 1, 0]),
        subject_activity: [
          group("available", { completed: 2 }),
          group("unavailable", { completed: 1 }),
          group("none", { completed: 2 }),
        ],
        subject_due_progress: [
          group("available", { due: 3, completed: 3, on_time: 2 }),
          group("unavailable", { due: 1, completed: 0, on_time: 0 }),
          group("none", { due: 2, completed: 1, on_time: 1 }),
        ],
      },
    },
    {
      start: current,
      end: current + 168 * hourMs,
      metrics: {
        completed_activity: 3,
        due: 4,
        due_completed: 2,
        due_on_time: 1,
        completion_rate: 0.5,
        on_time_rate: 0.25,
        overdue_at_cutoff: 1,
        daily_activity: buckets(current, current + 168 * hourMs, [3]),
        subject_activity: [
          group("available", { completed: 2 }),
          group("none", { completed: 1 }),
        ],
        subject_due_progress: [
          group("available", { due: 2, completed: 1, on_time: 1 }),
          group("none", { due: 2, completed: 1, on_time: 0 }),
        ],
      },
    },
  ];
}
// Finalized snapshots, stored the first time an ended period is requested.
const storedReports = new Map();
function storedRow(period) {
  return {
    id: randomUUID(),
    owner_id: user.id,
    period_start: pgTime(period.start),
    period_end: pgTime(period.end),
    reporting_timezone: "Asia/Kuala_Lumpur",
    local_start_date: klDate(period.start),
    local_end_date: klDate(period.end - 1),
    metrics: period.metrics,
    metrics_version: 1,
    finalized_at: pgTime(period.end + 9 * hourMs),
  };
}
function accountCreatedAt() {
  return reportClock.createdAt ?? reportPeriods()[0].start + hourMs;
}
function getMyReport(periodAt) {
  // A fixed instant returns an off-contract response to exercise validation.
  if (typeof periodAt === "string" && periodAt.startsWith("2001-"))
    return [200, { status: "final", metrics_version: 2 }];
  const now = databaseNow();
  const at = Date.parse(periodAt);
  const period = reportPeriods(now).find(({ start, end }) => start <= at && at < end);
  if (!Number.isFinite(at) || at > now || !period || period.end <= accountCreatedAt())
    return [400, { code: "22023", message: "Invalid report period" }];
  const row = storedRow(period);
  // Responses carry the report_json fields, not the table's id and owner.
  const response = (fields) => {
    const copy = { ...fields };
    delete copy.id;
    delete copy.owner_id;
    return copy;
  };
  if (period.end > now) {
    const live = response(row);
    delete live.finalized_at;
    return [200, { ...live, status: "provisional", cutoff: pgTime(now) }];
  }
  if (!storedReports.has(row.period_start)) storedReports.set(row.period_start, row);
  return [200, { ...response(storedReports.get(row.period_start)), status: "final" }];
}
function listMyReports({ before_start, max_count = 12 }) {
  if (!Number.isInteger(max_count) || max_count < 1 || max_count > 52)
    return [400, { code: "22023", message: "max_count must be between 1 and 52" }];
  const before = before_start === undefined ? Infinity : Date.parse(before_start);
  return [
    200,
    [...storedReports.values()]
      .filter((row) => Date.parse(row.period_start) < before)
      .sort((a, b) => Date.parse(b.period_start) - Date.parse(a.period_start))
      .slice(0, max_count),
  ];
}

const reply = (res, status, value) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
};

// The signed-in student's email preference. Mirrors the database: only
// weekly_email_enabled is writable, and the consent instant is recorded or
// cleared whenever it changes.
const profile = { weekly_email_enabled: false, weekly_email_consented_at: null };
let failProfileUpdates = false;
// Test controls for the workspace: the profile timezone, and failing reads.
const workspace = { timezone: "Asia/Kuala_Lumpur", failPlanner: false, failTasks: false };
// One-click unsubscribe: the fictional token that belongs to the student, and
// how many unsubscribe calls reached the "database".
let unsubscribeToken = null;
let unsubscribeCalls = 0;
// Student-readable status of the email for the most recently ended period's
// report, or null for none. Only the granted status columns are ever returned.
let previousDelivery = { status: "accepted", delivered_at: null };
function deliveryFor(reportId) {
  const row = [...storedReports.values()].find((stored) => stored.id === reportId);
  const previous = reportPeriods()[1];
  if (!row || !previousDelivery || row.period_start !== pgTime(previous.start)) return [];
  const accepted = previous.end + 8 * hourMs + 60000;
  return [
    {
      status: previousDelivery.status,
      scheduled_for: pgTime(previous.end + 8 * hourMs),
      accepted_at: ["accepted", "delivered", "bounced"].includes(previousDelivery.status)
        ? pgTime(accepted)
        : null,
      delivered_at:
        previousDelivery.status === "delivered" ? pgTime(accepted + 60000) : null,
    },
  ];
}

createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  // Test controls for invitation and recovery. Loopback fixture only. Passwords
  // are never reported; only whether a password change reached an account.
  if (url.pathname === "/__fixture/auth" && req.method === "POST") {
    let raw = "";
    for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    if (body.reset) resetAuth();
    if (body.recoverMode) authState.recoverMode = body.recoverMode;
    if (body.refreshMode) authState.refreshMode = body.refreshMode;
    for (const link of body.links ?? [])
      links.set(link.tokenHash, {
        type: link.type,
        email: link.email,
        used: false,
        expired: link.expired === true,
      });
    return reply(res, 200, {});
  }
  if (url.pathname === "/__fixture/auth" && req.method === "GET") {
    const activeSessions = {};
    for (const owner of sessions.values())
      if (owner.user.id !== user.id)
        activeSessions[owner.user.email] = (activeSessions[owner.user.email] ?? 0) + 1;
    return reply(res, 200, { ...authState, activeSessions });
  }
  // Test control for the workspace. `events` replaces the student's planner events.
  if (url.pathname === "/__fixture/workspace" && req.method === "POST") {
    let raw = "";
    for await (const part of req) raw += part;
    const { events: replaced, ...settings } = JSON.parse(raw);
    Object.assign(workspace, settings);
    if (replaced) {
      for (const row of [...events.values()])
        if (row.owner_id === user.id) events.delete(row.id);
      for (const given of replaced) {
        const row = {
          kind: "class",
          description: null,
          subject_id: null,
          ...noSeries,
          ...given,
        };
        const problem = eventProblem(row);
        if (problem) return reply(res, 400, { code: problem });
        const id = randomUUID();
        events.set(id, { ...row, id, owner_id: user.id, revision: 1 });
      }
    }
    return reply(res, 200, {});
  }
  // Test control for the simulated report clock. Loopback fixture only.
  if (url.pathname === "/__fixture/report-clock" && req.method === "POST") {
    let raw = "";
    for await (const part of req) raw += part;
    return reply(res, setReportClock(JSON.parse(raw).mode) ? 200 : 400, {});
  }
  // Test controls for email preference failures and delivery status.
  if (url.pathname === "/__fixture/email" && req.method === "POST") {
    let raw = "";
    for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    if ("failProfileUpdates" in body)
      failProfileUpdates = body.failProfileUpdates === true;
    if ("delivery" in body) previousDelivery = body.delivery;
    if ("unsubscribeToken" in body) {
      unsubscribeToken = body.unsubscribeToken;
      unsubscribeCalls = 0;
    }
    if ("enabled" in body) {
      profile.weekly_email_enabled = body.enabled === true;
      profile.weekly_email_consented_at = profile.weekly_email_enabled
        ? new Date().toISOString()
        : null;
    }
    return reply(res, 200, {});
  }
  if (url.pathname === "/__fixture/email" && req.method === "GET")
    return reply(res, 200, { enabled: profile.weekly_email_enabled, unsubscribeCalls });
  // unsubscribe_report_emails needs no session and returns nothing. Like the
  // Data API, it refuses GET, which runs read-only.
  if (url.pathname === "/rest/v1/rpc/unsubscribe_report_emails") {
    if (req.method !== "POST") return reply(res, 405, { code: "25006" });
    if (!req.headers.apikey) return reply(res, 401, {});
    let raw = "";
    for await (const part of req) raw += part;
    const { token } = JSON.parse(raw);
    unsubscribeCalls += 1;
    if (
      unsubscribeToken !== null &&
      token === unsubscribeToken &&
      profile.weekly_email_enabled
    ) {
      profile.weekly_email_enabled = false;
      profile.weekly_email_consented_at = null;
    }
    return reply(res, 200, null);
  }
  if (url.pathname.startsWith("/rest/v1/")) {
    if (req.headers.authorization !== "Bearer " + current()) return reply(res, 401, {});
    const resource = url.pathname.slice("/rest/v1/".length);
    // A gateway failure: no error code, as when the database cannot be reached.
    if (workspace.failWrites && !["GET", "HEAD"].includes(req.method))
      return reply(res, 502, {});
    if (resource === "profiles" && req.method === "GET")
      return reply(res, 200, {
        timezone: workspace.timezone,
        created_at: pgTime(accountCreatedAt()),
        ...profile,
      });
    // Row-level security: a student reads only their own report ids.
    if (resource === "weekly_reports" && req.method === "GET") {
      const start = Date.parse(url.searchParams.get("period_start")?.slice(3) ?? "");
      return reply(
        res,
        200,
        url.searchParams.get("owner_id") === "eq." + user.id
          ? [...storedReports.values()]
              .filter((row) => Date.parse(row.period_start) === start)
              .map(({ id }) => ({ id }))
          : [],
      );
    }
    if (resource === "email_deliveries" && req.method === "GET") {
      const select = (url.searchParams.get("select") ?? "").split(",");
      const granted = [
        "id",
        "owner_id",
        "report_id",
        "status",
        "scheduled_for",
        "accepted_at",
        "delivered_at",
        "created_at",
      ];
      if (select.some((column) => !granted.includes(column)))
        return reply(res, 401, { code: "42501", message: "permission denied" });
      return reply(res, 200, deliveryFor(url.searchParams.get("report_id")?.slice(3)));
    }
    if (resource === "subjects" && req.method === "GET")
      return reply(
        res,
        200,
        [...subjects.values()]
          .filter((row) => row.owner_id === user.id)
          .map(({ id, name }) => ({ id, name })),
      );
    const task = tasks.get(url.searchParams.get("id")?.slice(3));
    if (resource === "tasks" && req.method === "GET" && workspace.failTasks)
      return reply(res, 503, { code: "XX000", message: "unavailable" });
    if (resource === "planner_events" && req.method === "GET" && workspace.failPlanner)
      return reply(res, 503, { code: "XX000", message: "unavailable" });
    if (resource === "tasks" && req.method === "GET")
      return reply(
        res,
        200,
        filtered(
          [...tasks.values()].filter((row) => !row.deleted_at),
          url.searchParams,
        ),
      );
    // Row-level security: only the signed-in owner's events are ever visible.
    const ownEvents = () =>
      [...events.values()].filter((row) => row.owner_id === user.id);
    if (resource === "planner_events" && req.method === "GET")
      return reply(res, 200, filtered(ownEvents(), url.searchParams));
    if (resource === "planner_events" && req.method === "DELETE") {
      const matches = filtered(ownEvents(), url.searchParams);
      for (const row of matches) events.delete(row.id);
      return reply(
        res,
        200,
        matches.map(({ id }) => ({ id })),
      );
    }
    let raw = "";
    for await (const part of req) raw += part;
    const body = raw ? JSON.parse(raw) : {};
    if (resource === "profiles" && req.method === "PATCH") {
      // Column grants: students may update only the preference.
      if (Object.keys(body).some((key) => key !== "weekly_email_enabled"))
        return reply(res, 401, { code: "42501", message: "permission denied" });
      if (failProfileUpdates)
        return reply(res, 503, { code: "XX000", message: "unavailable" });
      if (url.searchParams.get("user_id") !== "eq." + user.id) return reply(res, 200, []);
      if (typeof body.weekly_email_enabled !== "boolean")
        return reply(res, 400, { code: "22P02" });
      if (body.weekly_email_enabled !== profile.weekly_email_enabled)
        profile.weekly_email_consented_at = body.weekly_email_enabled
          ? new Date().toISOString()
          : null;
      profile.weekly_email_enabled = body.weekly_email_enabled;
      return reply(res, 200, [{ weekly_email_enabled: profile.weekly_email_enabled }]);
    }
    if (resource === "subjects" && req.method === "POST") {
      if (!validName(body.name)) return reply(res, 400, { code: "23514" });
      const id = randomUUID();
      subjects.set(id, { id, owner_id: user.id, name: body.name });
      return reply(res, 201, {});
    }
    if (resource === "subjects" && req.method === "PATCH") {
      const subject = subjects.get(url.searchParams.get("id")?.slice(3));
      if (
        !subject ||
        url.searchParams.get("owner_id") !== "eq." + user.id ||
        !owned(subject.id)
      )
        return reply(res, 200, []);
      if (!validName(body.name)) return reply(res, 400, { code: "23514" });
      subject.name = body.name;
      return reply(res, 200, [{ id: subject.id }]);
    }
    if (resource === "planner_events" && req.method === "POST") {
      const row = {
        kind: "other",
        description: null,
        subject_id: null,
        ...Object.fromEntries(
          editable.filter((key) => key in body).map((key) => [key, body[key]]),
        ),
      };
      const problem = eventProblem(row);
      if (problem) return reply(res, 400, { code: problem });
      const id = randomUUID();
      events.set(id, { ...row, ...noSeries, id, owner_id: user.id, revision: 1 });
      return reply(res, 201, {});
    }
    if (resource === "planner_events" && req.method === "PATCH") {
      if (Object.keys(body).some((key) => !editable.includes(key)))
        return reply(res, 401, { code: "42501" });
      const [row] = filtered(ownEvents(), url.searchParams);
      if (!row) return reply(res, 200, []);
      const next = { ...row, ...body };
      const problem = eventProblem(next);
      if (problem) return reply(res, 400, { code: problem });
      // Mirror the trigger: any meaningful editable change advances the revision.
      if (editable.some((key) => next[key] !== row[key]))
        next.revision = row.revision + 1;
      events.set(row.id, next);
      return reply(res, 200, [next]);
    }
    const seriesFunction = seriesFunctions[resource.replace("rpc/", "")];
    if (seriesFunction && req.method === "POST")
      return reply(res, ...seriesFunction(body));
    if (resource === "rpc/get_my_report")
      return reply(res, ...getMyReport(body.period_at));
    if (resource === "rpc/list_my_reports") return reply(res, ...listMyReports(body));
    if (resource === "rpc/remove_subject") {
      if (!owned(body.subject_id)) return reply(res, 400, { code: "P0002" });
      for (const row of events.values())
        if (row.subject_id === body.subject_id) {
          row.subject_id = null;
          row.revision++;
        }
      for (const row of tasks.values())
        if (row.subject_id === body.subject_id) {
          row.subject_id = null;
          row.revision++;
        }
      subjects.delete(body.subject_id);
      return reply(res, 200, null);
    }
    if (
      resource === "tasks" &&
      (req.method === "POST" || req.method === "PATCH") &&
      body.subject_id &&
      !owned(body.subject_id)
    )
      return reply(res, 400, { code: "23503" });
    if (resource === "tasks" && req.method === "POST") {
      const id = randomUUID();
      tasks.set(id, {
        ...body,
        id,
        owner_id: user.id,
        status: "pending",
        revision: 1,
        completed_at: null,
        deleted_at: null,
        created_at: new Date().toISOString(),
      });
      return reply(res, 201, {});
    }
    if (resource === "tasks" && req.method === "PATCH") {
      if (
        !task ||
        task.deleted_at ||
        url.searchParams.get("revision") !== "eq." + task.revision
      )
        return reply(res, 200, []);
      // Mirror the database trigger: tracked fields advance the revision.
      const tracked = ["priority", "due_at", "subject_id"].some(
        (field) => field in body && body[field] !== task[field],
      );
      Object.assign(task, body);
      if (tracked) task.revision++;
      return reply(res, 200, [{ id: task.id }]);
    }
    const target = tasks.get(body.task_id);
    if (resource === "rpc/transition_task" && target && !target.deleted_at) {
      if (target.revision !== body.expected_revision)
        return reply(res, 400, { code: "40001", message: "Stale revision" });
      target.status = body.target_status;
      target.completed_at =
        target.status === "completed" ? new Date().toISOString() : null;
      target.revision++;
      return reply(res, 200, target.revision);
    }
    if (resource === "rpc/remove_task" && target) {
      target.deleted_at = new Date().toISOString();
      return reply(res, 200, null);
    }
    return reply(res, 404, {});
  }
  const bearer = req.headers.authorization?.replace(/^Bearer /, "");
  const account = bearer ? sessions.get(bearer) : undefined;
  if (url.pathname === "/auth/v1/token" && req.method === "POST") {
    let raw = "";
    for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    if (url.searchParams.get("grant_type") === "refresh_token") {
      if (authState.refreshMode === "rate_limited")
        return reply(res, 429, {
          code: 429,
          error_code: "over_request_rate_limit",
          msg: "Request rate limit reached",
        });
      if (authState.refreshMode === "refused")
        return reply(res, 400, {
          code: 400,
          error_code: "refresh_token_not_found",
          msg: "Invalid Refresh Token: Refresh Token Not Found",
        });
      return reply(res, 200, issueSession(accounts.get(user.email)));
    }
    const known = accounts.get(body.email);
    if (known && known.password !== null && body.password === known.password)
      return reply(res, 200, issueSession(known));
    return reply(res, 400, { code: "invalid_credentials", msg: "Invalid credentials" });
  }
  // Verifying an emailed link: each token works once, for its own type, and an
  // unknown, expired, used or altered token is refused alike.
  if (url.pathname === "/auth/v1/verify" && req.method === "POST") {
    let raw = "";
    for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    authState.verifyCalls += 1;
    const link = links.get(body.token_hash);
    if (!link || link.used || link.expired || link.type !== body.type)
      return reply(res, 403, {
        code: 403,
        error_code: "otp_expired",
        msg: "Email link is invalid or has expired",
      });
    link.used = true;
    return reply(res, 200, issueSession(accounts.get(link.email), "otp"));
  }
  // A recovery request answers alike for every address, as the real service
  // does, unless a test makes it refuse or fail.
  if (url.pathname === "/auth/v1/recover" && req.method === "POST") {
    let raw = "";
    for await (const part of req) raw += part;
    const { email } = JSON.parse(raw);
    authState.recoverRequests.push(email);
    if (authState.recoverMode === "rate_limited" && accounts.has(email))
      return reply(res, 429, {
        code: 429,
        error_code: "over_email_send_rate_limit",
        msg: "For security purposes, you can only request this after 59 seconds.",
      });
    if (authState.recoverMode === "down") return reply(res, 503, {});
    return reply(res, 200, {});
  }
  // Reading the user stands in for verifying a token's signature, which needs
  // no session. Changing it, like signing out, needs the session to exist.
  if (url.pathname === "/auth/v1/user" && req.method === "GET" && !issued.has(bearer))
    return reply(res, 401, { code: "bad_jwt", msg: "Invalid token" });
  if (url.pathname === "/auth/v1/user" && req.method === "GET")
    return reply(res, 200, issued.get(bearer).user);
  if (url.pathname.startsWith("/auth/v1/") && !account && issued.has(bearer))
    return reply(res, 403, {
      code: 403,
      error_code: "session_not_found",
      msg: "Session from session_id claim in JWT does not exist",
    });
  if (url.pathname === "/auth/v1/user" && !account)
    return reply(res, 401, { code: "bad_jwt", msg: "Invalid token" });
  if (url.pathname === "/auth/v1/user" && req.method === "PUT") {
    let raw = "";
    for await (const part of req) raw += part;
    const { password } = JSON.parse(raw);
    if (typeof password !== "string" || password.length < 6)
      return reply(res, 422, {
        code: 422,
        error_code: "weak_password",
        msg: "Password should be at least 6 characters.",
      });
    if (password === account.password)
      return reply(res, 422, {
        code: 422,
        error_code: "same_password",
        msg: "New password should be different from the old password.",
      });
    account.password = password;
    authState.passwordChanges.push(account.user.email);
    return reply(res, 200, account.user);
  }
  if (url.pathname === "/auth/v1/logout" && req.method === "POST") {
    // Signing out revokes sessions, except the main student's fixed token.
    const scope = url.searchParams.get("scope") ?? "global";
    authState.signOuts.push(scope);
    for (const [other, owner] of sessions) {
      if (owner !== account || other === current()) continue;
      const revoked =
        scope === "global" || (scope === "others" ? other !== bearer : other === bearer);
      if (revoked) sessions.delete(other);
    }
    res.writeHead(204).end();
    return;
  }
  return reply(res, url.pathname === "/" ? 200 : 404, {});
}).listen(31733, "127.0.0.1");
