import { expect, test, type Page } from "@playwright/test";
import { formatInstant } from "../../src/lib/reports";

// The fixture scripts three Kuala Lumpur periods relative to the current time:
// an irregular 160-hour first period, a finalized week and the live week.

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill("fictional@example.com");
  await page.getByLabel("Password", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function figures(page: Page, label: string, total = 4) {
  const list = page.locator(`dl[aria-label="${label}"]`);
  await expect(list.locator("dd")).toHaveCount(total);
  return Object.fromEntries(
    await list
      .locator("[data-slot=card]")
      .evaluateAll((cards) =>
        cards.map((card) => [
          card.querySelector("dt")!.textContent,
          (card.querySelector(".stat-value") ?? card.querySelector("dd"))!.textContent,
        ]),
      ),
  );
}

const periods = (page: Page) => page.getByRole("navigation", { name: "Report periods" });

test("reports require a verified session and send private redirects", async ({
  request,
}) => {
  for (const path of ["/reports", "/reports?period=2026-12-13T16:00:00.000Z"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toBe("/login");
    expect(response.headers()["cache-control"]).toContain("no-store");
  }
});

test("reports show live and finalized periods with historical navigation", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/reports");
  await expect(page.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible();

  // Live current week.
  await expect(page.getByRole("heading", { name: /^Week of / })).toBeVisible();
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
  await expect(page.getByText(/^In progress\. Figures update/)).toBeVisible();
  await expect(page.getByText(/Snapshot finalized/)).toHaveCount(0);
  expect(await figures(page, "Report summary")).toEqual({
    "Tasks completed": "3",
    "Completion rate": "50%",
    "On-time rate": "25%",
    "Overdue now": "1",
  });
  await expect(
    page.getByText("2 of 4 tasks due in this period are completed, 1 on time."),
  ).toBeVisible();
  const daily = page
    .getByRole("list", { name: "Daily completions" })
    .getByRole("listitem");
  await expect(daily).toHaveCount(7);
  await expect(daily.first()).toContainText("3 completed");
  const bySubject = page.getByRole("list", { name: "Completions by subject" });
  await expect(bySubject.getByRole("listitem")).toHaveText([
    /Fictional Algebra\s*2 completed/,
    /No subject\s*1 completed/,
  ]);
  await expect(
    periods(page).getByRole("link", { name: "Current period" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(periods(page).getByText("Next period")).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  // Weekly emails are closed, so a student who never opted in sees nothing here.
  await expect(page.getByRole("heading", { name: "Email delivery" })).toHaveCount(0);

  // Previous finalized week, addressed by its canonical UTC start.
  await periods(page).getByRole("link", { name: "Previous period" }).click();
  await expect(page).toHaveURL(/\/reports\?period=\d{4}-\d{2}-\d{2}T16%3A00%3A00\.000Z$/);
  await expect(page.getByText("Final", { exact: true })).toBeVisible();
  // The fixture finalized the week nine hours after it ended. The time is
  // shown in the reporting timezone, and Live periods never show one.
  const previousStart = decodeURIComponent(
    new URL(page.url()).searchParams.get("period")!,
  );
  const finalizedAt = new Date(Date.parse(previousStart) + 177 * 3600000).toISOString();
  const finalized = page.getByText(/^Snapshot finalized /);
  await expect(finalized).toHaveText(
    `Snapshot finalized ${formatInstant(finalizedAt, "Asia/Kuala_Lumpur")}. Later task changes do not alter this report.`,
  );
  await expect(finalized.locator("time")).toHaveAttribute("datetime", finalizedAt);
  expect(await figures(page, "Report summary")).toEqual({
    "Tasks completed": "5",
    "Completion rate": "66.7%",
    "On-time rate": "50%",
    "Overdue at period end": "2",
  });
  await expect(
    page.getByText("4 of 6 tasks due in this period were completed, 3 on time."),
  ).toBeVisible();
  await expect(daily).toHaveCount(7);
  const progress = page.getByRole("list", { name: "Due-task progress by subject" });
  await expect(progress.getByRole("listitem")).toHaveText([
    /Fictional Algebra\s*3 of 3 completed, 2 on time/,
    /Removed subject \(no longer available, name not recorded\)\s*0 of 1 completed, 0 on time/,
    /No subject\s*1 of 2 completed, 1 on time/,
  ]);
  const finalizedUrl = page.url();
  const history = page.getByRole("list", { name: "Finalized reports" });
  await expect(history.locator("a[aria-current=page]")).toHaveText(/^Week of /);

  // The account's first period: irregular, partial first day and empty.
  await periods(page).getByRole("link", { name: "Previous period" }).click();
  await expect(page).toHaveURL(/\/reports\?period=\d{4}-\d{2}-\d{2}T00%3A00%3A00\.000Z$/);
  await expect(page.getByRole("heading", { name: /^Period of / })).toBeVisible();
  await expect(
    page.getByText(/This period lasts 160 hours instead of a full week/),
  ).toBeVisible();
  expect(await figures(page, "Report summary")).toEqual({
    "Tasks completed": "0",
    "Completion rate": "N/A",
    "On-time rate": "N/A",
    "Overdue at period end": "0",
  });
  await expect(page.getByText("No tasks were completed in this period.")).toBeVisible();
  await expect(
    page.getByText(
      "No tasks were due in this period, so the completion and on-time rates are N/A.",
    ),
  ).toBeVisible();
  await expect(page.getByText("(16 hours, 8:00 AM to 12:00 AM)")).toBeVisible();
  await expect(page.getByText("No completions to group by subject.")).toBeVisible();
  await expect(periods(page).getByText("Previous period")).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(
    page.getByText("This is the first period since your account was created."),
  ).toBeVisible();
  await expect(history.getByRole("link")).toHaveCount(2);

  // Forward again through canonical identifiers.
  await periods(page).getByRole("link", { name: "Next period" }).click();
  await expect(page).toHaveURL(finalizedUrl);
  await periods(page).getByRole("link", { name: "Next period" }).click();
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
  await periods(page).getByRole("link", { name: "Current period" }).click();
  await expect(page).toHaveURL(/\/reports$/);
});

test("dashboard weekly figures match the current report", async ({ page }) => {
  await signIn(page);
  // Both figures sit under the reporting period they belong to.
  const period = page.getByRole("region", { name: /^Week of / });
  const title = (await period.getByRole("heading").textContent())!;
  const dashboard = await figures(page, "This reporting period", 2);
  expect(Object.keys(dashboard)).toEqual(["Tasks completed", "Completion rate"]);
  await page.getByRole("link", { name: "View report" }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  expect(await figures(page, "Report summary")).toMatchObject(dashboard);
});

test("invalid, unavailable and off-contract periods show accessible errors", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/reports?period=last-week");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "That report link is not valid.",
  );
  await page.goto("/reports?period=2099-01-05T00:00:00.000Z");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "No report exists for that period. Reports cover the periods from your account's creation up to now.",
  );
  await page.getByRole("link", { name: "Go to the current report" }).click();
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
  // The fixture answers this instant with an unsupported metrics version.
  await page.goto("/reports?period=2001-01-01T00:00:00.000Z");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "This report is temporarily unavailable.",
  );
  await expect(page.getByRole("link", { name: "Retry" })).toHaveAttribute(
    "href",
    "/reports?period=2001-01-01T00%3A00%3A00.000Z",
  );
});

test("reports layout, navigation, keyboard and themes work across widths", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page);
  await page.goto("/reports");
  await expect(
    page
      .getByRole("navigation", { name: "Workspace navigation" })
      .getByRole("link", { name: "Reports" }),
  ).toHaveAttribute("aria-current", "page");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator(`html.${colorScheme}`)).toBeVisible();
    for (const width of [320, 360, 375, 390, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(
        page.getByRole("heading", { name: "Daily completions" }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }

  await page.setViewportSize({ width: 375, height: 900 });
  const mobile = page.getByRole("navigation", { name: "Mobile navigation" });
  await expect(mobile.getByRole("link", { name: "Reports" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const tops = await mobile
    .locator(":scope > a, :scope > button")
    .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
  // Home, Tasks, Planner, Reports and More.
  expect(tops).toHaveLength(5);
  expect(new Set(tops).size).toBe(1);

  // Keyboard: move to the previous period and back to the current one.
  await periods(page).getByRole("link", { name: "Previous period" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Final", { exact: true })).toBeVisible();
  await periods(page).getByRole("link", { name: "Current period" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/reports$/);
  await expect(page.getByText("Live", { exact: true })).toBeVisible();

  await page.goto("/dashboard");
  await mobile.getByRole("link", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await page.setViewportSize({ width: 1280, height: 900 });
});

test("the current report stays live across clock skew, boundaries and new accounts", async ({
  page,
}) => {
  // The fixture simulates the database clock; always restore real time.
  const clock = (mode: string) =>
    page.request.post("http://127.0.0.1:31733/__fixture/report-clock", {
      data: { mode },
    });
  await signIn(page);
  try {
    for (const mode of ["database-ahead", "new-account", "database-behind"]) {
      expect((await clock(mode)).ok()).toBe(true);
      await page.goto("/reports");
      await expect(page.getByText("Live", { exact: true })).toBeVisible();
      expect(await figures(page, "Report summary")).toEqual({
        "Tasks completed": "3",
        "Completion rate": "50%",
        "On-time rate": "25%",
        "Overdue now": "1",
      });
      await expect(periods(page).getByText("Next period")).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      if (mode === "new-account")
        await expect(
          page.getByText("This is the first period since your account was created."),
        ).toBeVisible();
      // The dashboard shows the same live period, never the one that ended.
      const live = page.getByRole("heading", { name: /^(Week|Period) of / }).first();
      const title = (await live.textContent())!;
      await page.goto("/dashboard");
      await expect(page.getByRole("region", { name: title, exact: true })).toBeVisible();
    }
  } finally {
    expect((await clock("normal")).ok()).toBe(true);
  }
});
