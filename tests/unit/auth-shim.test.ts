import { describe, expect, it } from "vitest";
import { authShimAction } from "../../supabase/tests/auth-shim.mjs";

describe("database test runner Auth shim", () => {
  it("never alters a database that already has the column", () => {
    expect(
      authShimAction({ hasColumn: true, container: undefined, publishedPorts: "" }),
    ).toBe("skip");
    expect(
      authShimAction({
        hasColumn: true,
        container: "supabase_db_local",
        publishedPorts: "5432/tcp -> 0.0.0.0:54322",
      }),
    ).toBe("skip");
  });

  it("refuses to alter a database reached over TCP", () => {
    expect(
      authShimAction({ hasColumn: false, container: undefined, publishedPorts: "" }),
    ).toBe("refuse");
  });

  it("refuses to alter a container that publishes ports", () => {
    expect(
      authShimAction({
        hasColumn: false,
        container: "shared-db",
        publishedPorts: "5432/tcp -> 127.0.0.1:54322\n",
      }),
    ).toBe("refuse");
    // An unreadable port listing is treated as published.
    expect(
      authShimAction({ hasColumn: false, container: "unknown", publishedPorts: "?" }),
    ).toBe("refuse");
  });

  it("adds the column only to a disposable container without published ports", () => {
    expect(
      authShimAction({
        hasColumn: false,
        container: "unitools-test",
        publishedPorts: "",
      }),
    ).toBe("add");
    expect(
      authShimAction({
        hasColumn: false,
        container: "unitools-test",
        publishedPorts: "\n",
      }),
    ).toBe("add");
  });
});
