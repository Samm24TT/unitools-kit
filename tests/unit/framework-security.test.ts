import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it, vi } from "vitest";
import nextConfig from "../../next.config.ts";

vi.mock("server-only", () => ({}));

// SEC-01 reviewed the December 15, 2026 Next.js advisories against these
// conditions. Each test pins one that keeps the application outside an
// advisory's preconditions, so a change that reintroduces one is reviewed.

const src = join(process.cwd(), "src");

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const sources = sourceFiles(src).map((path) => ({
  name: relative(process.cwd(), path).replace(/\\/g, "/"),
  text: readFileSync(path, "utf8"),
}));

describe("framework security configuration", () => {
  it("builds to the default output directory and accepts no remote images", () => {
    // GHSA-rq6j-fh97-5944 needs a distDir inside a served folder;
    // GHSA-7v27-pfr2-q832 needs remote image sources.
    expect(nextConfig.distDir).toBeUndefined();
    expect(nextConfig.images).toBeUndefined();
  });

  it("uses neither the image optimizer nor downloaded fonts", () => {
    // GHSA-8887-pcm3-cj28 and GHSA-7v27-pfr2-q832 need /_next/image input;
    // GHSA-ccxq-p9j9-rxm5 needs next/font/google.
    for (const { name, text } of sources) {
      expect(text, name).not.toMatch(/["']next\/image["']/);
      expect(text, name).not.toMatch(/["']next\/font\/google["']/);
    }
  });

  it("matches proxy paths without query conditions", async () => {
    // GHSA-v3w4-h9c5-whmh needs a matcher with query conditions. Pages also
    // verify the session themselves, so the proxy is never the only guard.
    const { config } = await import("@/proxy");
    expect(config.matcher.length).toBeGreaterThan(0);
    for (const entry of config.matcher) expect(typeof entry).toBe("string");
  });

  it("redirects only to fixed paths in this application", () => {
    // GHSA-4f2j-f7g9-g3gf needs a redirect chain that leaves the application.
    let checked = 0;
    for (const { name, text } of sources) {
      for (const [, args] of text.matchAll(
        /\b(?:redirect|permanentRedirect|NextResponse\.redirect)\(([^;]*?)\);/g,
      )) {
        checked += 1;
        expect(args, name).not.toContain("${");
        const literals = [...args.matchAll(/["'`]([^"'`]*)["'`]/g)].map(([, v]) => v);
        expect(literals.length, `${name}: ${args}`).toBeGreaterThan(0);
        for (const target of literals) expect(target, name).toMatch(/^\/(?!\/)/);
        // No variable target: the arguments are literals and a condition.
        expect(
          args.replace(/["'`][^"'`]*["'`]/g, "").replace(/[\s?:]|\w+/g, ""),
          `${name}: ${args}`,
        ).toBe("");
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("streams from no route handler", () => {
    // GHSA-88fg-wmqf-r2vf needs a streaming GET handler without HEAD.
    const routes = sources.filter(({ name }) => /\/route\.ts$/.test(name));
    expect(routes.length).toBeGreaterThan(0);
    for (const { name, text } of routes)
      expect(text, name).not.toMatch(/ReadableStream|TransformStream|text\/event-stream/);
  });
});
