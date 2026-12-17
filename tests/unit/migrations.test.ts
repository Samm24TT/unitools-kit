import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const supabase = join(process.cwd(), "supabase");

// SHA-256 of each migration applied to the development project, over its
// committed (LF) text. Applied migrations are never edited; a change here
// needs a new forward migration instead.
const applied: Record<string, string> = {
  "20261215100000_database_foundation.sql":
    "75c422db434ced3d65a9a18a01ecc114b149ba571ecfb64a50fac552208181d4",
  "20261216100000_planner_events.sql":
    "5406ed01c9cbcbbb90ba3efd4129ca1791c750930340986b1dfcda198ae90998",
  "20261216200000_weekly_reports.sql":
    "fd2ab889b9c5e2b506513ce617d252c152a261c58d8f1c6ba2bdc4f595b4d60a",
  "20261217100000_email_deliveries.sql":
    "738c68cc8ebf3f7b9395ccdd24c79b1eecc78d978ad945e5bcb82977d626bf5b",
};

// SQL without comments, so documentation may mention what code may not do.
const code = (text: string) => text.replace(/--[^\n]*/g, "");

const sha256 = (path: string) =>
  createHash("sha256")
    .update(readFileSync(path, "utf8").replace(/\r\n/g, "\n"))
    .digest("hex");

describe("database migrations", () => {
  it("keeps every applied migration byte-identical", () => {
    for (const [name, hash] of Object.entries(applied))
      expect(sha256(join(supabase, "migrations", name)), name).toBe(hash);
  });

  it("keeps the dispatcher proposal out of anything the CLI applies", () => {
    const migrations = readdirSync(join(supabase, "migrations"));
    for (const name of migrations) {
      expect(name).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
      const text = code(readFileSync(join(supabase, "migrations", name), "utf8"));
      // Scheduling is proposed for M4-03E2 only.
      expect(text, name).not.toMatch(
        /\b(pg_cron|pg_net|cron\.schedule|net\.http_post)\b/,
      );
    }
    expect(migrations).not.toContain("report_email_dispatch.sql");
    expect(readdirSync(join(supabase, "proposals"))).toEqual([
      "report_email_dispatch.sql",
    ]);
    const proposal = readFileSync(
      join(supabase, "proposals", "report_email_dispatch.sql"),
      "utf8",
    );
    expect(proposal).toMatch(/^-- PROPOSAL for M4-03E2\. Not a migration/);
    // Activation stays out of even the proposal's executable statements.
    expect(code(proposal)).not.toMatch(
      /cron\.schedule|insert into unitools_private\.email_dispatch_settings/,
    );

    // db reset and start load only migrations: no declarative schema files and no seed.
    const config = readFileSync(join(supabase, "config.jsonc"), "utf8");
    expect(config).toMatch(/"schema_paths":\s*\[\s*\]/);
    expect(config).toMatch(/"seed":\s*\{\s*(\/\/[^\n]*\n\s*)*"enabled":\s*false/);
  });
});
