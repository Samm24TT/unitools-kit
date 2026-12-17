import { fromBase64Url, sha256Hex, toBase64Url, utf8 } from "./encoding.ts";

/**
 * Unsubscribe tokens for weekly report emails.
 *
 * Every retry of one email must send an identical request, and the database
 * keeps only hashes, so the sender derives each token instead of storing it:
 * the unpadded base64url encoding of HMAC-SHA-256 over the delivery id, keyed
 * by a dedicated secret of at least 256 random bits. Each token is a stable
 * 43-character string carrying 256 bits that nobody without the key can
 * predict. The database stores only the SHA-256 hash of the token text. The
 * raw token appears only in the email's unsubscribe link and List-Unsubscribe
 * header, and is never logged, stored or sent as provider metadata.
 */

/** Exactly the shape the sender issues: 32 bytes, unpadded base64url. */
export const unsubscribeTokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function isUnsubscribeToken(value: unknown): value is string {
  return typeof value === "string" && unsubscribeTokenPattern.test(value);
}

/**
 * Parses EMAIL_UNSUBSCRIBE_SECRET: unpadded base64url of at least 32 bytes
 * from a cryptographically secure generator. Returns null when it is missing,
 * malformed or too short.
 */
export function parseUnsubscribeSecret(
  value: string | undefined,
): Uint8Array<ArrayBuffer> | null {
  const bytes = value === undefined ? null : fromBase64Url(value.trim());
  return bytes && bytes.length >= 32 ? bytes : null;
}

export async function importUnsubscribeKey(
  secret: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  if (secret.length < 32)
    throw new Error("The unsubscribe secret must be at least 256 bits");
  return crypto.subtle.importKey(
    "raw",
    secret,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

const deliveryIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The token for one delivery: base64url(HMAC-SHA-256(key, delivery id)). */
export async function deriveUnsubscribeToken(
  key: CryptoKey,
  deliveryId: string,
): Promise<string> {
  if (!deliveryIdPattern.test(deliveryId)) throw new Error("Invalid delivery id");
  const mac = await crypto.subtle.sign("HMAC", key, utf8(deliveryId));
  return toBase64Url(new Uint8Array(mac));
}

/** The value the database stores: SHA-256 of the token text, as hex. */
export function unsubscribeTokenHash(token: string): Promise<string> {
  return sha256Hex(token);
}

/**
 * The confirmation page a person opens from the email, which only a POST can
 * act on, and the RFC 8058 one-click endpoint for the List-Unsubscribe header.
 */
export function unsubscribeUrls(appOrigin: string, token: string) {
  const query = `?token=${encodeURIComponent(token)}`;
  return {
    page: new URL(`/unsubscribe${query}`, appOrigin).href,
    oneClick: new URL(`/unsubscribe/one-click${query}`, appOrigin).href,
  };
}
