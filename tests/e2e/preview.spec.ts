import { expect, test, type Page } from "@playwright/test";

async function fitViewport(page: Page) {
  const widths = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
  }));
  expect(widths.content).toBeLessThanOrEqual(widths.viewport);
}

for (const [width, colorScheme] of [320, 360, 375, 390, 768, 1024, 1280].flatMap(
  (width) => (["light", "dark"] as const).map((theme) => [width, theme] as const),
)) {
  test(`fictional ${colorScheme} dashboard fits at ${width}px with local fonts and clean browser output`, async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme });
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
    await expect(page.getByText("Demo account", { exact: true })).toHaveCount(1);
    await expect(page.getByText(/Fictional data\. Trying the controls/)).toHaveCount(1);
    await expect(page.getByRole("heading", { name: "Weekly activity" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Subjects progress" })).toBeVisible();
    await expect(page.getByText("Database assignment")).toBeVisible();
    const completion = page.getByRole("checkbox", {
      name: "Complete Database assignment",
    });
    await expect(completion).toHaveCSS("width", "44px");
    await expect(completion).toHaveCSS("height", "44px");
    const circle = completion.locator("..").locator(".task-marker");
    await expect(circle).toHaveCSS("width", "24px");
    await expect(circle).toHaveCSS("height", "24px");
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

test("dashboard fixtures agree across statistics, activity, and subject goals", async ({
  page,
}) => {
  await page.goto("/preview");
  const statistics = page.getByRole("region", { name: "Dashboard statistics" });
  const overdue = statistics.getByRole("heading", { name: "Overdue" }).locator("../..");
  await expect(overdue).toHaveAttribute("data-tone", "error");
  await expect(overdue.getByText("2", { exact: true })).toBeVisible();
  await expect(statistics.getByText("5", { exact: true })).toBeVisible();
  await expect(statistics.getByText("12", { exact: true })).toBeVisible();
  await expect(statistics.getByText("80%", { exact: true })).toBeVisible();
  const progress = statistics.getByRole("progressbar", { name: "Weekly progress" });
  await expect(progress).toHaveAttribute("value", "12");
  await expect(progress).toHaveAttribute("max", "15");
  await expect(progress).toHaveAttribute("aria-valuetext", "12 of 15 tasks");
  for (const [subject, completed, target] of [
    ["Database Systems", "5", "6"],
    ["Software Development", "4", "5"],
    ["Academic Communication", "3", "4"],
  ]) {
    const subjectProgress = page.getByRole("progressbar", {
      name: `${subject} weekly progress`,
    });
    await expect(subjectProgress).toHaveAttribute("value", completed);
    await expect(subjectProgress).toHaveAttribute("max", target);
  }
  const chart = page.getByRole("figure");
  await expect(chart).toHaveAccessibleName(
    "Weekly activity: Monday 2, Tuesday 3, Wednesday 2, Thursday 3, Friday (today) 2, Saturday 0, Sunday 0. Total: 12.",
  );
  await expect(chart.locator(".activity-day > span")).toHaveText([
    "Mon",
    "Tue",
    "Wed",
    "Thu",
    "Fri",
    "Sat",
    "Sun",
  ]);
  await expect(chart.locator("[data-today=true]")).toHaveText("Fri");
  await expect(page.getByText("Today", { exact: true })).toHaveAttribute(
    "data-tone",
    "warning",
  );
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`dashboard contrast and active navigation in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/preview");
    const root = page.locator(`html.${colorScheme}`);
    await expect(root).toBeVisible();
    const pairs = [
      ["foreground", "background", 4.5],
      ["card-foreground", "card", 4.5],
      ["muted-foreground", "card", 4.5],
      ["muted-foreground", "secondary", 4.5],
      ["primary-foreground", "primary", 4.5],
      ["primary-foreground", "primary-hover", 4.5],
      ["success", "success-bg", 4.5],
      ["destructive", "danger-bg", 4.5],
      ["destructive", "card", 4.5],
      ["warning", "warning-bg", 4.5],
      ["warning", "card", 4.5],
      ["info", "info-bg", 4.5],
      ["input", "card", 3],
      ["ring", "background", 3],
      ["ring", "card", 3],
      ["primary-boundary", "card", 3],
      ["primary-soft", "secondary", 3],
      ["chart-bar-edge", "card", 3],
      ["navigation-indicator", "navigation-current", 3],
      ["brand", "background", 4.5],
      ["brand", "card", 4.5],
    ] as const;
    const palette = await root.evaluate((element, pairs) => {
      const style = getComputedStyle(element);
      const tokens = new Set(
        pairs.flatMap(([foreground, background]) => [foreground, background]),
      );
      return Object.fromEntries(
        [...tokens].map((token) => {
          const value = style.getPropertyValue(`--${token}`).trim();
          const hex = value.replace(/^#([\da-f])([\da-f])([\da-f])$/i, "#$1$1$2$2$3$3");
          return [token, hex];
        }),
      );
    }, pairs);
    function luminance(hex: string) {
      expect(hex).toMatch(/^#[a-f0-9]{6}$/i);
      const [red, green, blue] = hex
        .slice(1)
        .match(/../g)!
        .map((value) => {
          const channel = parseInt(value, 16) / 255;
          return channel <= 0.04045
            ? channel / 12.92
            : ((channel + 0.055) / 1.055) ** 2.4;
        });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    }
    for (const [foreground, background, minimum] of pairs) {
      const first = luminance(palette[foreground]) + 0.05;
      const second = luminance(palette[background]) + 0.05;
      expect(
        Math.max(first, second) / Math.min(first, second),
        `${foreground} on ${background}`,
      ).toBeGreaterThanOrEqual(minimum);
    }
    expect(palette.background).toBe(colorScheme === "dark" ? "#0b0d12" : "#fafafa");
    expect(palette.primary).toBe(colorScheme === "dark" ? "#4f46e5" : "#171717");
    const chart = page.getByRole("figure");
    await expect(chart.locator(".activity-bar").first()).toHaveCSS(
      "background-color",
      colorScheme === "dark" ? "rgb(59, 63, 140)" : "rgb(102, 102, 102)",
    );
    await expect(chart.locator("[data-today=true] .activity-bar")).toHaveCSS(
      "background-color",
      colorScheme === "dark" ? "rgb(165, 180, 252)" : "rgb(79, 70, 229)",
    );

    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 850 });
      const desktop = width >= 768;
      const nav = page.getByRole("navigation", {
        name: desktop ? "Workspace navigation" : "Mobile navigation",
      });
      const current = nav.getByRole("link", { name: desktop ? "Overview" : "Home" });
      const other = nav.getByRole("link", { name: "Tasks" });
      await other.hover();
      const hoverFill = await other.evaluate(
        (link) => getComputedStyle(link).backgroundColor,
      );
      await expect(current).not.toHaveCSS("background-color", hoverFill);
      await current.hover();
      await expect(current).not.toHaveCSS("background-color", hoverFill);
      await expect(current).toHaveAttribute("aria-current", "page");
      await expect(current.locator("span")).toHaveCSS(
        "text-decoration-line",
        "underline",
      );
    }
  });

  test(`preview controls have visible keyboard focus and preserve the sample in ${colorScheme}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/preview");
    const addTask = page.getByRole("button", { name: "Add task", exact: true });
    await addTask.focus();
    await expect(addTask).toHaveCSS("outline-width", "2px");
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Add task preview" });
    await expect(dialog).toHaveAccessibleDescription(/Task creation is unavailable/);
    const close = dialog.getByRole("button", { name: "Close" });
    await expect(close).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(addTask).toBeFocused();
    await page.keyboard.press("Tab");
    const completion = page.getByRole("checkbox", {
      name: "Complete Database assignment",
    });
    await expect(completion).toBeFocused();
    await expect(completion).toHaveCSS("outline-style", "solid");
    await expect(completion).toHaveAccessibleDescription(
      /does not change the sample statistics/,
    );
    await expect(completion).not.toBeChecked();
    await page.keyboard.press("Space");
    await expect(completion).toBeChecked();
    await expect(
      page.getByRole("progressbar", { name: "Weekly progress", exact: true }),
    ).toHaveAttribute("value", "12");
    await page.keyboard.press("Space");
    await expect(completion).not.toBeChecked();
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

test("the fictional weekly email preview renders self-contained HTML and text", async ({
  page,
  request,
}) => {
  const html = await request.get("/preview/email");
  expect(html.status()).toBe(200);
  expect(html.headers()["content-type"]).toContain("text/html");
  expect(html.headers()["cache-control"]).toContain("no-store");
  expect(html.headers()["content-security-policy"]).toContain("default-src 'none'");
  const body = await html.text();
  expect(body).toContain("Week of 14 Dec – 20 Dec 2026");
  expect(body).not.toMatch(/<img|<script/i);
  const text = await (
    await request.get("/preview/email?format=text&sample=empty")
  ).text();
  expect(text).toContain("Completion rate: N/A");
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/preview/email");
    await expect(
      page.getByRole("heading", { name: "Week of 14 Dec – 20 Dec 2026" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
});
