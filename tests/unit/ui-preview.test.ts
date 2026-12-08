import { describe, expect, it } from "vitest";
import {
  destinations,
  previewHref,
  resolveDestination,
} from "@/components/layout/navigation";
import { isUiPreviewEnabled } from "@/lib/ui-preview";

describe("preview isolation", () => {
  it.each([undefined, "", "false", "1", "TRUE"])(
    "defaults to disabled for %s",
    (value) => {
      expect(isUiPreviewEnabled(value)).toBe(false);
    },
  );
  it("requires an explicit true value", () => {
    expect(isUiPreviewEnabled("true")).toBe(true);
  });
});

describe("workspace destinations", () => {
  it("keeps every destination inside preview and resolves its link", () => {
    expect(resolveDestination()?.id).toBe("overview");
    for (const { id } of destinations.slice(1)) {
      expect(previewHref(id)).toBe(`/preview/${id}`);
      expect(resolveDestination([id])?.id).toBe(id);
    }
    expect(resolveDestination(["unknown"])).toBeUndefined();
    expect(resolveDestination(["tasks", "nested"])).toBeUndefined();
  });
  it("keeps Subjects and Settings in the mobile More menu", () => {
    expect(destinations.filter(({ mobile }) => !mobile).map(({ id }) => id)).toEqual([
      "subjects",
      "settings",
    ]);
  });
});
