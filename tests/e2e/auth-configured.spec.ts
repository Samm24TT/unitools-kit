import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill("fictional@example.com");
  await page.getByLabel("Password", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

// The fixture profile uses Asia/Kuala_Lumpur, which has a fixed UTC+8 offset.
function klLocal(offsetMs: number) {
  return new Date(Date.now() + 8 * 3600000 + offsetMs).toISOString().slice(0, 16);
}

async function createTask(page: Page, title: string, deadline = "") {
  const form = page.getByRole("form", { name: "Add task" });
  await form.getByLabel("Title", { exact: true }).fill(title);
  if (deadline) await form.getByLabel(/^Deadline/).fill(deadline);
  await form.getByRole("button", { name: "Create task" }).click();
  await expect(taskItem(page, title)).toBeVisible();
}

function taskItem(page: Page, title: string) {
  return page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: title }) });
}

async function removeTask(page: Page, title: string) {
  const item = taskItem(page, title);
  await item.getByRole("button", { name: "Remove", exact: true }).click();
  await item.getByRole("button", { name: "Confirm removal" }).click();
  await expect(item).toHaveCount(0);
}

test("server login accepts only the fixture account and logout removes access", async ({
  page,
}) => {
  await page.goto("/login?next=https://example.com");
  await page.getByLabel("Email").fill("fictional@example.com");
  await page.getByLabel("Password", { exact: true }).fill("wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Sign-in failed. Check your email and password and try again.",
  );
  await page.getByLabel("Email").fill("fictional@example.com");
  await page.getByLabel("Password", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Upcoming deadlines" })).toBeVisible();
  await expect(page.getByText("Demo account")).toHaveCount(0);
  await page.goto("/login");
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
});

test("task workspace creates, edits, filters, completes and removes a task", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto("/login");
  await page.getByLabel("Email").fill("fictional@example.com");
  await page.getByLabel("Password", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.setViewportSize({ width: 320, height: 850 });
  await page.goto("/tasks");
  await expect(page.getByText("No tasks yet.")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await page.getByLabel("Title", { exact: true }).fill("Fictional assignment");
  await page.getByRole("button", { name: "Create task" }).focus();
  await page.keyboard.press("Enter");
  const item = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: "Fictional assignment" }) });
  await expect(item).toBeVisible();
  await page.reload();
  await expect(item).toBeVisible();
  await item.getByText("Edit task", { exact: true }).click();
  await item.getByLabel("Title", { exact: true }).fill("Updated assignment");
  await item.getByRole("button", { name: "Save changes" }).click();
  const updated = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: "Updated assignment" }) });
  await expect(updated).toBeVisible();
  await page.getByLabel("Search titles").fill("no match");
  await expect(page.getByText("No tasks match these filters.")).toBeVisible();
  await page.getByLabel("Search titles").clear();
  await updated.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(updated.getByRole("button", { name: "Reopen" })).toBeVisible();
  await updated.getByRole("button", { name: "Reopen" }).click();
  await expect(
    updated.getByRole("button", { name: "Complete", exact: true }),
  ).toBeVisible();
  await updated.getByRole("button", { name: "Remove", exact: true }).click();
  await updated.getByRole("button", { name: "Confirm removal" }).click();
  await expect(page.getByText("No tasks yet.")).toBeVisible();
});

test("invalid session cookies never grant workspace access", async ({
  page,
  context,
}) => {
  await context.addCookies([
    { name: "sb-127-auth-token", value: "base64-invalid", url: "http://127.0.0.1:41734" },
  ]);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
});

test("task form keeps rejected input for correction", async ({ page }) => {
  await signIn(page);
  await page.goto("/tasks");
  const form = page.getByRole("form", { name: "Add task" });
  await form.getByLabel("Title", { exact: true }).fill("   ");
  await form.getByLabel("Description (optional)").fill("Fictional notes to keep");
  await form.getByLabel("Priority").selectOption("High");
  await form.getByRole("button", { name: "Create task" }).click();
  await expect(form.getByRole("alert")).toContainText("Check the title");
  await expect(form.getByLabel("Description (optional)")).toHaveValue(
    "Fictional notes to keep",
  );
  await expect(form.getByLabel("Priority")).toHaveValue("3");
  await expect(page.getByText("No tasks yet.")).toBeVisible();
});

test("dashboard reports live task statistics and seven-day deadlines", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signIn(page);
  await page.goto("/tasks");
  await createTask(page, "Fictional upcoming quiz", klLocal(2 * 86400000));
  await createTask(page, "Fictional late essay", klLocal(-86400000));
  await createTask(page, "Fictional distant project", klLocal(10 * 86400000));
  await createTask(page, "Fictional finished lab");
  await taskItem(page, "Fictional finished lab")
    .getByRole("button", { name: "Complete", exact: true })
    .click();
  await expect(
    taskItem(page, "Fictional finished lab").getByRole("button", { name: "Reopen" }),
  ).toBeVisible();
  await taskItem(page, "Fictional upcoming quiz")
    .getByRole("button", { name: "Start" })
    .click();
  await expect(
    taskItem(page, "Fictional upcoming quiz").getByRole("button", {
      name: "Mark pending",
    }),
  ).toBeVisible();

  await page.getByLabel("Status").selectOption("Completed");
  await expect(page.getByRole("listitem").getByRole("heading")).toHaveCount(1);
  await page.getByLabel("Status").selectOption("All statuses");
  await page.getByLabel("Sort by").selectOption("Deadline");
  await expect(page.getByRole("listitem").getByRole("heading")).toHaveText([
    "Fictional late essay",
    "Fictional upcoming quiz",
    "Fictional distant project",
    "Fictional finished lab",
  ]);

  await page.goto("/dashboard");
  const stat = (label: string) =>
    page.locator("dt", { hasText: label }).locator("xpath=following-sibling::dd");
  await expect(stat("Active tasks")).toHaveText("3");
  await expect(stat("In progress")).toHaveText("1");
  await expect(stat("Completed")).toHaveText("1");
  await expect(stat("Overdue")).toHaveText("1");
  const upcoming = page
    .locator("[data-slot=card]")
    .filter({ has: page.getByRole("heading", { name: "Upcoming deadlines" }) })
    .getByRole("listitem");
  await expect(upcoming).toHaveCount(1);
  await expect(upcoming).toContainText("Fictional upcoming quiz");

  await page.getByRole("link", { name: "Manage tasks" }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  for (const title of [
    "Fictional upcoming quiz",
    "Fictional late essay",
    "Fictional distant project",
    "Fictional finished lab",
  ])
    await removeTask(page, title);
  await expect(page.getByText("No tasks yet.")).toBeVisible();
});

test("stale task revisions are rejected and the view refreshes", async ({
  page,
  context,
}) => {
  await signIn(page);
  await page.goto("/tasks");
  await createTask(page, "Fictional shared reading");
  const other = await context.newPage();
  await other.goto("/tasks");
  await taskItem(page, "Fictional shared reading")
    .getByRole("button", { name: "Complete", exact: true })
    .click();
  await expect(
    taskItem(page, "Fictional shared reading").getByRole("button", { name: "Reopen" }),
  ).toBeVisible();
  const stale = taskItem(other, "Fictional shared reading");
  await stale.getByRole("button", { name: "Start" }).click();
  await expect(stale.getByRole("alert")).toContainText("This task changed");
  await expect(stale.getByRole("button", { name: "Reopen" })).toBeVisible();
  await other.close();
  await removeTask(page, "Fictional shared reading");
});

test("task workspace reflows without horizontal scrolling", async ({ page }) => {
  await signIn(page);
  await page.goto("/tasks");
  await createTask(page, "Fictional responsive check", klLocal(86400000));
  for (const width of [320, 360, 375, 390, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(taskItem(page, "Fictional responsive check")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await removeTask(page, "Fictional responsive check");
});
