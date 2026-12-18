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
    { name: "sb-127-auth-token", value: "base64-invalid", url: "http://127.0.0.1:31734" },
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
    page
      .locator('dl[aria-label="Task statistics"] dt', { hasText: label })
      .locator("xpath=following-sibling::dd");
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

function subjectCard(page: Page, name: string) {
  return page
    .getByRole("list", { name: "Subjects" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
}

async function createSubject(page: Page, name: string) {
  const form = page.getByRole("form", { name: "Add subject" });
  await form.getByLabel("Subject name").fill(name);
  await form.getByRole("button", { name: "Add subject" }).click();
  await expect(subjectCard(page, name)).toBeVisible();
}

async function removeSubject(page: Page, name: string) {
  const card = subjectCard(page, name);
  await card.getByRole("button", { name: "Remove subject" }).click();
  await card.getByRole("button", { name: "Confirm removal" }).click();
  await expect(card).toHaveCount(0);
}

async function createSubjectTask(page: Page, title: string, subject: string) {
  const form = page.getByRole("form", { name: "Add task" });
  await form.getByLabel("Title", { exact: true }).fill(title);
  await form.getByLabel("Subject (optional)").selectOption({ label: subject });
  await form.getByRole("button", { name: "Create task" }).click();
  await expect(taskItem(page, title)).toBeVisible();
}

function stat(card: ReturnType<typeof subjectCard>, label: string) {
  return card.locator("dt", { hasText: label }).locator("xpath=following-sibling::dd");
}

test("subjects organize tasks with live progress and survive-safe removal", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page);
  await page.goto("/subjects");
  await expect(
    page.getByText("No subjects yet. Add one to organize your tasks."),
  ).toBeVisible();

  const add = page.getByRole("form", { name: "Add subject" });
  await add.getByLabel("Subject name").fill("   ");
  await add.getByRole("button", { name: "Add subject" }).click();
  await expect(add.getByRole("alert")).toHaveText(
    "Enter a subject name of 1 to 120 characters.",
  );
  await expect(add.getByLabel("Subject name")).toHaveAttribute("maxlength", "120");

  await createSubject(page, "Fictional Physics");
  await createSubject(page, "Fictional History");

  await page.goto("/tasks");
  await createSubjectTask(page, "Fictional lab report", "Fictional Physics");
  await createSubjectTask(page, "Fictional essay outline", "Fictional Physics");
  await createSubjectTask(page, "Fictional timeline", "Fictional History");
  await createTask(page, "Fictional unsorted note");
  await expect(taskItem(page, "Fictional lab report")).toContainText(
    "Subject: Fictional Physics",
  );
  await taskItem(page, "Fictional lab report")
    .getByRole("button", { name: "Complete", exact: true })
    .click();
  await expect(
    taskItem(page, "Fictional lab report").getByRole("button", { name: "Reopen" }),
  ).toBeVisible();

  // Editing moves a task between subjects.
  const outline = taskItem(page, "Fictional essay outline");
  await outline.getByText("Edit task", { exact: true }).click();
  await outline
    .getByLabel("Subject (optional)")
    .selectOption({ label: "Fictional History" });
  await outline.getByRole("button", { name: "Save changes" }).click();
  await expect(outline).toContainText("Subject: Fictional History");

  const titles = page.getByRole("listitem").getByRole("heading");
  await page.getByLabel("Subject filter").selectOption({ label: "Fictional Physics" });
  await expect(titles).toHaveText(["Fictional lab report"]);
  await page.getByLabel("Subject filter").selectOption({ label: "No subject" });
  await expect(titles).toHaveText(["Fictional unsorted note"]);

  await page.goto("/subjects");
  const physics = subjectCard(page, "Fictional Physics");
  await expect(stat(physics, "Total")).toHaveText("1");
  await expect(stat(physics, "Open")).toHaveText("0");
  await expect(stat(physics, "Completed")).toHaveText("1");
  await expect(physics.getByRole("progressbar")).toHaveAttribute(
    "aria-valuetext",
    "1 of 1 task completed",
  );
  await expect(physics).toContainText("100% complete");
  const history = subjectCard(page, "Fictional History");
  await expect(stat(history, "Total")).toHaveText("2");
  await expect(stat(history, "Open")).toHaveText("2");
  await expect(history).toContainText("0% complete");

  await history.getByText("Rename subject", { exact: true }).click();
  await history.getByLabel("New name").fill("Fictional World History");
  await history.getByRole("button", { name: "Save name" }).click();
  const world = subjectCard(page, "Fictional World History");
  await expect(world).toBeVisible();

  await world
    .getByRole("link", { name: "View tasks for Fictional World History" })
    .click();
  await expect(page).toHaveURL(/\/tasks\?subject=[0-9a-f-]{36}$/);
  await expect(page.getByLabel("Subject filter")).toHaveValue(/[0-9a-f-]{36}/);
  // Tasks without deadlines fall back to newest first.
  await expect(titles).toHaveText(["Fictional timeline", "Fictional essay outline"]);

  await page.goto("/dashboard");
  const progress = page.getByRole("list", { name: "Subject progress" });
  await expect(progress.getByRole("listitem")).toHaveCount(2);
  await expect(progress).toContainText("100% complete");
  await expect(progress).toContainText("2 open, 0 completed");

  await page.goto("/subjects");
  const removing = subjectCard(page, "Fictional World History");
  await removing.getByRole("button", { name: "Remove subject" }).click();
  await expect(removing).toContainText(
    "Its 2 tasks will stay in your task list without a subject. Task history is kept.",
  );
  await removing.getByRole("button", { name: "Confirm removal" }).click();
  await expect(removing).toHaveCount(0);

  await page.goto("/tasks");
  for (const title of ["Fictional essay outline", "Fictional timeline"]) {
    await expect(taskItem(page, title)).toBeVisible();
    await expect(taskItem(page, title)).not.toContainText("Subject:");
  }
  await page.goto("/tasks?subject=5ab1ec70-0000-4000-8000-0000000000f0");
  await expect(page.getByLabel("Subject filter")).toHaveValue("");
  for (const title of [
    "Fictional lab report",
    "Fictional essay outline",
    "Fictional timeline",
    "Fictional unsorted note",
  ])
    await removeTask(page, title);
  await page.goto("/subjects");
  await removeSubject(page, "Fictional Physics");
  await expect(
    page.getByText("No subjects yet. Add one to organize your tasks."),
  ).toBeVisible();
});

test("subject operations reject another account's subject", async ({ page }) => {
  const foreign = "5ab1ec70-0000-4000-8000-0000000000f0";
  await signIn(page);
  await page.goto("/subjects");
  await expect(page.getByText("Fictional foreign subject")).toHaveCount(0);
  await createSubject(page, "Fictional Geography");
  const card = subjectCard(page, "Fictional Geography");

  await card.getByText("Rename subject", { exact: true }).click();
  const rename = card.getByRole("form", { name: "Rename Fictional Geography" });
  await rename.locator("input[name=id]").evaluate((input, id) => {
    (input as HTMLInputElement).value = id;
  }, foreign);
  await rename.getByLabel("New name").fill("Fictional takeover");
  await rename.getByRole("button", { name: "Save name" }).click();
  await expect(rename.getByRole("alert")).toContainText("unavailable");

  await card.getByRole("button", { name: "Remove subject" }).click();
  const confirm = card.getByRole("form", {
    name: "Confirm removal of Fictional Geography",
  });
  await confirm.locator("input[name=id]").evaluate((input, id) => {
    (input as HTMLInputElement).value = id;
  }, foreign);
  await confirm.getByRole("button", { name: "Confirm removal" }).click();
  // Both the tampered rename and the tampered removal report the subject as unavailable.
  await expect(card.getByRole("alert").filter({ hasText: "unavailable" })).toHaveCount(2);

  await page.goto("/tasks");
  const form = page.getByRole("form", { name: "Add task" });
  await form.getByLabel("Title", { exact: true }).fill("Fictional borrowed subject");
  await form.locator("select[name=subject_id]").evaluate((select, id) => {
    const option = document.createElement("option");
    option.value = id;
    select.append(option);
    (select as HTMLSelectElement).value = id;
  }, foreign);
  await form.getByRole("button", { name: "Create task" }).click();
  await expect(form.getByRole("alert")).toHaveText(
    "That subject is unavailable. Choose another subject or leave it blank.",
  );
  await expect(form.getByLabel("Title", { exact: true })).toHaveValue(
    "Fictional borrowed subject",
  );
  await expect(page.getByText("No tasks yet.")).toBeVisible();

  await page.goto("/subjects");
  await expect(page.getByText("Fictional takeover")).toHaveCount(0);
  await removeSubject(page, "Fictional Geography");
});

test("subjects navigation and layout work across widths and themes", async ({ page }) => {
  await signIn(page);
  await page.goto("/subjects");
  await createSubject(page, "Fictional responsive subject with a deliberately long name");
  await expect(
    page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", {
      name: "Subjects",
    }),
  ).toHaveAttribute("aria-current", "page");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator(`html.${colorScheme}`)).toBeVisible();
    for (const width of [320, 360, 375, 390, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(
        page.getByRole("heading", { name: "Subjects", level: 1 }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/dashboard");
  const mobile = page.getByRole("navigation", { name: "Mobile navigation" });
  const tops = await mobile
    .locator(":scope > a, :scope > button")
    .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
  // Home, Tasks, Planner, Reports and More.
  expect(tops).toHaveLength(5);
  expect(new Set(tops).size).toBe(1);
  await mobile.getByRole("button", { name: "More" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Subjects" }).click();
  await expect(page).toHaveURL(/\/subjects$/);
  await expect(mobile.getByRole("button", { name: "More" })).toHaveAttribute(
    "data-current",
    "true",
  );

  await page.setViewportSize({ width: 1280, height: 800 });
  await removeSubject(page, "Fictional responsive subject with a deliberately long name");
});
