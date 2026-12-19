import { describe, expect, it } from "vitest";
import { product } from "@/lib/product";

describe("product metadata", () => {
  it("uses the approved product name and tagline", () => {
    expect(product.name).toBe("AnyWeek");
    expect(product.wordmark).toBe("anyweek");
    expect(product.tagline).toBe("Less stress. More progress.");
  });

  it("uses the landing page description for search metadata", () => {
    expect(product.description).toBe(
      "Organize your tasks, plan your week and stay on top of university life — all in one place.",
    );
  });
});
