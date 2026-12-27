// Signs fictional students in to a local API with the application's own client.
import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** `onRequest` runs for every request a signed-in client sends. */
export function localClients({ origin, secret }, onRequest) {
  const token = (sub, role, lifetime = 3600) => {
    const exp = Math.floor(Date.now() / 1000) + lifetime;
    const text = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub, role, exp })}`;
    return `${text}.${createHmac("sha256", secret).update(text).digest("base64url")}`;
  };
  const signedIn = (sub) => {
    const client = createClient(origin, "sb_publishable_fictional_local_key", {
      accessToken: async () => token(sub, "authenticated"),
      global: {
        fetch: (url, options) => {
          onRequest();
          return globalThis.fetch(String(url).replace("/rest/v1", ""), options);
        },
      },
    });
    // The application also asks its client who is signed in.
    const auth = {
      getClaims: async () => ({ data: { claims: { sub } }, error: null }),
    };
    return Object.defineProperty(client, "auth", { value: auth });
  };
  return { token, signedIn };
}
