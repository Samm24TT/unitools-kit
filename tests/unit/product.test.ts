import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  dataCopyHref,
  deletionHref,
  feedbackHref,
  operator,
  product,
} from "@/lib/product";

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe("product metadata", () => {
  it("uses the approved product name, headline and tagline", () => {
    expect(product.name).toBe("AnyWeek");
    expect(product.wordmark).toBe("anyweek");
    expect(product.headline).toBe("Your whole university week, in one place.");
    expect(product.tagline).toBe("Less stress. More progress.");
  });

  it("keeps every owner placeholder in product.ts", () => {
    const placed = files(join(process.cwd(), "src"))
      .filter((path) => /\.(ts|tsx|css)$/.test(path))
      .filter((path) => /TODO-[A-Z]/.test(readFileSync(path, "utf8")))
      .map((path) => relative(process.cwd(), path).replace(/\\/g, "/"));
    // Empty once the owner has filled everything in.
    expect(["", "src/lib/product.ts"]).toContain(placed.join());
  });

  it("builds usable links and a bare domain from the owner's details", () => {
    for (const value of Object.values(operator)) expect(value.trim()).toBe(value);
    for (const value of Object.values(operator)) expect(value).not.toBe("");
    expect(new URL(`https://${operator.domain}`).pathname).toBe("/");
    expect(operator.domain).not.toMatch(/[:/]/);
    expect(feedbackHref).toBe(
      `mailto:${operator.contactEmail}?subject=AnyWeek%20feedback`,
    );
    // A request for a copy must never read as a deletion request.
    expect(dataCopyHref).toBe(
      `mailto:${operator.contactEmail}?subject=Copy%20of%20my%20AnyWeek%20data`,
    );
    expect(deletionHref).toBe(
      `mailto:${operator.contactEmail}?subject=Delete%20my%20AnyWeek%20account`,
    );
  });
});
