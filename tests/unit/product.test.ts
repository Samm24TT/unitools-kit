import { describe, expect, it } from "vitest";
import { product } from "@/lib/product";

describe("product metadata", () => {
  it("uses the approved temporary product name", () => {
    expect(product.name).toBe("UniTools Kit");
  });

  it("uses the landing page description for search metadata", () => {
    expect(product.description).toBe(
      "Organize your tasks, plan your week and stay on top of university life — all in one place.",
    );
  });
});
