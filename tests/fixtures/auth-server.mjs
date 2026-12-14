import { Buffer } from "node:buffer";
import { createServer } from "node:http";
import { URL } from "node:url";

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
const reply = (res, status, value) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
};

createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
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
