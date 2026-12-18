import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { fromBase64Url, sha256Hex, toBase64Url } from "@/lib/email-sender/encoding";
import {
  deriveUnsubscribeToken,
  importUnsubscribeKey,
  isUnsubscribeToken,
  parseUnsubscribeSecret,
  unsubscribeTokenHash,
  unsubscribeUrls,
} from "@/lib/email-sender/unsubscribe";

// Fictional key material for tests only.
const secret = new Uint8Array(32).map((_, index) => index * 7 + 3);
const secretText = toBase64Url(secret);
const deliveryA = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
const deliveryB = "6fa459ea-ee8a-4ca4-894e-db77e160355e";

describe("unsubscribe token derivation", () => {
  it("is base64url HMAC-SHA-256 over the delivery id", async () => {
    const key = await importUnsubscribeKey(secret);
    const token = await deriveUnsubscribeToken(key, deliveryA);
    const reference = createHmac("sha256", Buffer.from(secret))
      .update(deliveryA)
      .digest("base64url");
    expect(token).toBe(reference);
    expect(token).toHaveLength(43);
    expect(isUnsubscribeToken(token)).toBe(true);
  });

  it("is stable per email and distinct between emails and keys", async () => {
    const key = await importUnsubscribeKey(secret);
    const again = await importUnsubscribeKey(parseUnsubscribeSecret(secretText)!);
    const other = await importUnsubscribeKey(new Uint8Array(32).fill(9));
    const a = await deriveUnsubscribeToken(key, deliveryA);
    expect(await deriveUnsubscribeToken(again, deliveryA)).toBe(a);
    expect(await deriveUnsubscribeToken(key, deliveryB)).not.toBe(a);
    expect(await deriveUnsubscribeToken(other, deliveryA)).not.toBe(a);
  });

  it("stores only the SHA-256 of the token text, as the database computes it", async () => {
    const key = await importUnsubscribeKey(secret);
    const token = await deriveUnsubscribeToken(key, deliveryA);
    const hash = await unsubscribeTokenHash(token);
    expect(hash).toBe(createHash("sha256").update(token, "utf8").digest("hex"));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(token);
  });

  it("requires a canonical base64url secret of at least 256 bits", async () => {
    expect(parseUnsubscribeSecret(secretText)).toEqual(secret);
    expect(parseUnsubscribeSecret(undefined)).toBeNull();
    expect(parseUnsubscribeSecret("")).toBeNull();
    expect(parseUnsubscribeSecret(toBase64Url(new Uint8Array(31)))).toBeNull();
    expect(parseUnsubscribeSecret(`${secretText}=`)).toBeNull();
    expect(parseUnsubscribeSecret("+".repeat(43))).toBeNull();
    expect(parseUnsubscribeSecret("not a secret!")).toBeNull();
    await expect(importUnsubscribeKey(new Uint8Array(16))).rejects.toThrow();
    await expect(
      deriveUnsubscribeToken(await importUnsubscribeKey(secret), "not-a-delivery"),
    ).rejects.toThrow();
  });

  it("links to the confirmation page and the one-click endpoint on the app origin", () => {
    const token = "a".repeat(43);
    expect(unsubscribeUrls("https://app.example.test/", token)).toEqual({
      page: `https://app.example.test/unsubscribe?token=${token}`,
      oneClick: `https://app.example.test/unsubscribe/one-click?token=${token}`,
    });
  });

  it("accepts only the issued token shape", () => {
    for (const bad of [
      undefined,
      null,
      1,
      "",
      "a".repeat(42),
      "a".repeat(44),
      `${"a".repeat(42)}=`,
    ])
      expect(isUnsubscribeToken(bad)).toBe(false);
  });

  it("round-trips the byte helpers", async () => {
    expect(fromBase64Url(toBase64Url(secret))).toEqual(secret);
    expect(fromBase64Url("@@")).toBeNull();
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
