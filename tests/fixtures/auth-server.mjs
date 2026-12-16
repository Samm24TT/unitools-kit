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
const token = (exp) =>
  [
    encode({ alg: "HS256", typ: "JWT" }),
    encode({ sub: user.id, exp, aud: "authenticated" }),
    "ZmljdGlvbmFs",
  ].join(".");
const current = () => token(4102444800);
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
// Applies the PostgREST filters the application uses: eq, gt, gte, lt and is.null.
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
      if (operator === "gt") return compare > 0;
      if (operator === "gte") return compare >= 0;
      if (operator === "lt") return compare < 0;
      return true;
    }),
  );
}
const reply = (res, status, value) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
};

createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname.startsWith("/rest/v1/")) {
    if (req.headers.authorization !== "Bearer " + current()) return reply(res, 401, {});
    const resource = url.pathname.slice("/rest/v1/".length);
    if (resource === "profiles")
      return reply(res, 200, { timezone: "Asia/Kuala_Lumpur" });
    if (resource === "subjects" && req.method === "GET")
      return reply(
        res,
        200,
        [...subjects.values()]
          .filter((row) => row.owner_id === user.id)
          .map(({ id, name }) => ({ id, name })),
      );
    const task = tasks.get(url.searchParams.get("id")?.slice(3));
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
      events.set(id, { ...row, id, owner_id: user.id, revision: 1 });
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
      return reply(res, 200, [{ id: row.id }]);
    }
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
  if (url.pathname === "/auth/v1/token" && req.method === "POST") {
    let raw = "";
    for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    if (body.email === user.email && body.password === "fixture-password") {
      return reply(res, 200, {
        access_token: current(),
        expires_in: 3600,
        refresh_token: "fixture-refresh",
        token_type: "bearer",
        user,
      });
    }
    return reply(res, 400, { code: "invalid_credentials", msg: "Invalid credentials" });
  }
  if (
    url.pathname === "/auth/v1/user" &&
    req.headers.authorization === "Bearer " + current()
  ) {
    return reply(res, 200, user);
  }
  if (url.pathname === "/auth/v1/user")
    return reply(res, 401, { code: "bad_jwt", msg: "Invalid token" });
  if (url.pathname === "/auth/v1/logout" && req.method === "POST") {
    res.writeHead(204).end();
    return;
  }
  return reply(res, url.pathname === "/" ? 200 : 404, {});
}).listen(41733, "127.0.0.1");
