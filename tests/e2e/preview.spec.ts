import { expect, test, type Page } from "@playwright/test";

async function fitViewport(page: Page) {
  const widths = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
  }));
  expect(widths.content).toBeLessThanOrEqual(widths.viewport);
}

for (const width of [320, 360, 390, 768, 1024, 1280]) {
  test(`fictional dashboard fits at ${width}px with local fonts and clean browser output`, async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const issues: string[] = [];
    const externalFonts: string[] = [];
    page.on("pageerror", (error) => issues.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error" || /hydrat/i.test(message.text()))
        issues.push(message.text());
    });
    page.on("requestfailed", (request) => issues.push(`Failed ${request.url()}`));
    page.on("response", (response) => {
      if (response.status() >= 400)
        issues.push(`HTTP ${response.status()} ${response.url()}`);
    });
    page.on("request", (request) => {
      if (request.resourceType() === "font" && new URL(request.url()).origin !== baseURL)
        externalFonts.push(request.url());
    });
    expect((await page.goto("/preview"))?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: "Welcome back, student" }),
    ).toBeVisible();
    await expect(page.getByText("Fictional preview", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Weekly activity" })).toBeVisible();
    await expect(page.getByText("Database assignment")).toBeVisible();
    if (width < 768) {
      await expect(
        page
          .getByRole("navigation", { name: "Mobile navigation" })
          .getByRole("link", { name: "Home" }),
      ).toHaveAttribute("aria-current", "page");
      const target = await page
        .getByRole("button", { name: "More", exact: true })
        .boundingBox();
      expect(target?.width).toBeGreaterThanOrEqual(44);
      expect(target?.height).toBeGreaterThanOrEqual(44);
    } else {
      const sidebar = page.getByRole("complementary", { name: "Workspace sidebar" });
      await expect(sidebar.getByRole("link", { name: "Overview" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect
        .poll(async () => (await sidebar.boundingBox())?.width)
        .toBe(width < 1024 ? 64 : 224);
    }
    await fitViewport(page);
    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      const family = getComputedStyle(document.body).fontFamily;
      return {
        family,
        weights: [...document.fonts]
          .filter(
            (font) =>
              font.status === "loaded" &&
              family.includes(font.family.replaceAll('"', "")),
          )
          .map((font) => font.weight),
        requests: performance
          .getEntriesByType("resource")
          .map((r) => r.name)
          .filter((url) => url.endsWith(".woff2")),
      };
    });
    expect(fonts.family).toMatch(/poppins/i);
    expect(fonts.weights).toEqual(expect.arrayContaining(["400", "500", "600"]));
    expect(fonts.requests).toHaveLength(3);
    expect(externalFonts).toEqual([]);
    expect(issues).toEqual([]);
  });
}

test("keyboard can collapse, expand and persist the desktop sidebar", async ({
  page,
}) => {
  await page.goto("/preview");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await expect(page.getByRole("link", { name: "Skip to content" })).toHaveCSS(
    "outline-style",
    "solid",
  );
  const collapse = page.getByRole("button", { name: "Collapse sidebar" });
  await collapse.focus();
  await expect(collapse).toBeFocused();
  await page.keyboard.press("Enter");
  const expand = page.getByRole("button", { name: "Expand sidebar" });
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  await expect(expand).toBeVisible();
  await expand.click();
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  await page
    .getByRole("navigation", { name: "Workspace navigation" })
    .getByRole("link", { name: "Tasks" })
    .click();
  await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Workspace navigation" })
      .getByRole("link", { name: "Tasks" }),
  ).toHaveAttribute("aria-current", "page");
});

test("mobile More manages focus, closes on Escape, and links to preview panels", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/preview");
  const more = page.getByRole("button", { name: "More", exact: true });
  await more.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "More" });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(more).toBeFocused();
  await more.click();
  await sheet.getByRole("link", { name: "Subjects" }).click();
  await expect(page.getByRole("heading", { name: "Subjects", level: 1 })).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Mobile navigation" })
      .getByRole("button", { name: "More" }),
  ).toHaveAttribute("data-current", "true");
  await fitViewport(page);
});

test("theme selector persists explicit choices and tracks system changes", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.goto("/preview");
  const root = page.locator("html");
  const appearance = page.getByRole("banner").getByRole("button", { name: "Appearance" });
  const choose = async (name: string) => {
    await appearance.click();
    await page.getByRole("menuitemradio", { name, exact: true }).click();
  };
  await expect(root).toHaveClass(/\blight\b/);
  await choose("Dark");
  await expect(root).toHaveClass(/\bdark\b/);
  await page.reload();
  await expect(root).toHaveClass(/\bdark\b/);
  await choose("Light");
  await expect(root).toHaveClass(/\blight\b/);
  await choose("System");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(root).toHaveClass(/\bdark\b/);
  await page.reload();
  await expect(root).toHaveClass(/\bdark\b/);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(root).toHaveClass(/\blight\b/);
});
