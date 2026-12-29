import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  chooseTaskAction,
  createTask,
  klLocal,
  openAddTask,
  removeTask,
  revealTask,
  setCompleted,
  signIn,
  taskCheckbox,
  taskItem,
  widths,
} from "./task-helpers";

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
  await expect(page.getByRole("heading", { name: "Subject progress" })).toBeVisible();
  await expect(page.getByText("Demo account")).toHaveCount(0);
  await page.goto("/login");
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
});

test("task workspace creates, edits, filters, completes and removes a task", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signIn(page);
  await page.setViewportSize({ width: 320, height: 850 });
  await page.goto("/tasks");
  await expect(page.getByText("No tasks yet.")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  const add = await openAddTask(page);
  await add.getByLabel("Title", { exact: true }).fill("Fictional assignment");
  await add.getByRole("button", { name: "Create task" }).focus();
  await page.keyboard.press("Enter");
  await expect(taskItem(page, "Fictional assignment")).toBeVisible();
  await page.reload();
  await expect(taskItem(page, "Fictional assignment")).toBeVisible();

  await chooseTaskAction(page, "Fictional assignment", "Edit");
  const edit = page.getByRole("form", { name: "Edit Fictional assignment" });
  await edit.getByLabel("Title", { exact: true }).fill("Updated assignment");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(taskItem(page, "Updated assignment")).toBeVisible();

  await page.getByLabel("Search titles").fill("no match");
  await expect(page.getByText("No tasks match these filters.")).toBeVisible();
  await page.getByLabel("Search titles").clear();
  await setCompleted(page, "Updated assignment", true);
  await setCompleted(page, "Updated assignment", false);
  await removeTask(page, "Updated assignment");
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
  const form = await openAddTask(page);
  await form.getByLabel("Title", { exact: true }).fill("   ");
  await form.getByLabel("Description (optional)").fill("Fictional notes to keep");
  await form.getByLabel("Priority").selectOption("High");
  await form.getByRole("button", { name: "Create task" }).click();
  await expect(form.getByRole("alert")).toContainText("Check the title");
  await expect(form.getByLabel("Description (optional)")).toHaveValue(
    "Fictional notes to keep",
  );
  await expect(form.getByLabel("Priority")).toHaveValue("3");
  await page.keyboard.press("Escape");
  await expect(page.getByText("No tasks yet.")).toBeVisible();
});

/** Lets the access token run out, so the next request has to refresh the session. */
async function expireAccess(page: Page) {
  const context = page.context();
  const cookies = await context.cookies();
  const cookie = cookies.find(({ name }) => name.endsWith("-auth-token"));
  if (!cookie) throw new Error("No session cookie");
  const session = JSON.parse(
    Buffer.from(cookie.value.replace("base64-", ""), "base64url").toString(),
  );
  session.expires_at = Math.floor(Date.now() / 1000) - 10;
  const value = Buffer.from(JSON.stringify(session)).toString("base64url");
  await context.addCookies([{ ...cookie, value: `base64-${value}` }]);
}
const setAuth = (page: Page, data: object) =>
  page.request.post("http://127.0.0.1:31733/__fixture/auth", { data });
const setWorkspace = (page: Page, data: object) =>
  page.request.post("http://127.0.0.1:31733/__fixture/workspace", { data });

test.describe("a save that fails", () => {
  test.afterEach(async ({ page }) => {
    await setAuth(page, { refreshMode: "ok" });
    await setWorkspace(page, { failWrites: false, events: [] });
  });

  for (const [reason, message, fail, recover] of [
    [
      "a rate-limited session refresh",
      "you are signed out for now",
      async (page: Page) => {
        await expireAccess(page);
        await setAuth(page, { refreshMode: "rate_limited" });
      },
      (page: Page) => setAuth(page, { refreshMode: "ok" }),
    ],
    [
      "a database that cannot be reached",
      "could not be saved. Try again in a moment",
      (page: Page) => setWorkspace(page, { failWrites: true }),
      (page: Page) => setWorkspace(page, { failWrites: false }),
    ],
  ] as const)
    test(`keeps the typed text after ${reason}`, async ({ page }) => {
      const check = async (form: Locator, button: string, field: Locator) => {
        const text = await field.inputValue();
        await fail(page);
        await form.getByRole("button", { name: button }).click();
        await expect(form.getByRole("alert")).toContainText(message);
        await expect(field).toHaveValue(text);
        await recover(page);
        await form.getByRole("button", { name: button }).click();
      };
      await signIn(page);

      await page.goto("/tasks");
      const task = await openAddTask(page);
      await task.getByLabel("Title", { exact: true }).fill("Fictional kept essay");
      await task.getByLabel("Priority").selectOption("High");
      const notes = task.getByLabel("Description (optional)");
      await notes.fill("Fictional long notes");
      await check(task, "Create task", notes);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(taskItem(page, "Fictional kept essay")).toHaveCount(1);
      await removeTask(page, "Fictional kept essay");

      await page.goto("/subjects");
      const subject = page.getByRole("form", { name: "Add subject" });
      await subject.getByLabel("Subject name").fill("Fictional kept subject");
      await check(subject, "Add subject", subject.getByLabel("Subject name"));
      await expect(subjectCard(page, "Fictional kept subject")).toHaveCount(1);
      await removeSubject(page, "Fictional kept subject");

      await page.goto("/planner");
      await page.getByRole("button", { name: "Add event" }).first().click();
      const event = page.getByRole("form", { name: "Add event" });
      await event.getByLabel("Title").fill("Fictional kept event");
      await event.getByLabel("Starts", { exact: true }).fill("03:10");
      await event.getByLabel("Ends", { exact: true }).fill("03:20");
      await check(event, "Add event", event.getByLabel("Title"));
      await expect(event.getByLabel("Title")).toHaveValue("");
    });

  test("a refused session still ends, and signing out works while limited", async ({
    page,
  }) => {
    const session = async () =>
      (await page.context().cookies()).filter(
        ({ name, value }) => name.endsWith("-auth-token") && value,
      ).length;
    // Rate limited: no page opens, but the session survives and works again later.
    await signIn(page);
    await expireAccess(page);
    await setAuth(page, { refreshMode: "rate_limited" });
    await page.goto("/tasks");
    await expect(page).toHaveURL(/\/login$/);
    expect(await session()).toBe(1);
    await setAuth(page, { refreshMode: "ok" });
    await page.goto("/tasks");
    await expect(page).toHaveURL(/\/tasks$/);
    // Signing out removes it even then.
    await expireAccess(page);
    await setAuth(page, { refreshMode: "rate_limited" });
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(await session()).toBe(0);
    // A session that Auth refuses is gone for good.
    await setAuth(page, { refreshMode: "ok" });
    await signIn(page);
    await expireAccess(page);
    await setAuth(page, { refreshMode: "refused" });
    await page.goto("/tasks");
    await expect(page).toHaveURL(/\/login$/);
    expect(await session()).toBe(0);
  });
});

test("task filters and sorting agree with the dashboard's deadline counts", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signIn(page);
  await page.goto("/tasks");
  await createTask(page, "Fictional upcoming quiz", { deadline: klLocal(2 * 86400000) });
  await createTask(page, "Fictional late essay", { deadline: klLocal(-86400000) });
  await createTask(page, "Fictional distant project", {
    deadline: klLocal(10 * 86400000),
  });
  await createTask(page, "Fictional finished lab");
  await setCompleted(page, "Fictional finished lab", true);
  await chooseTaskAction(page, "Fictional upcoming quiz", "Start");
  await expect(taskItem(page, "Fictional upcoming quiz")).toContainText("In progress");

  const titles = page.getByRole("listitem").getByRole("heading");
  await page.getByLabel("Status").selectOption("Completed");
  await expect(titles).toHaveText(["Fictional finished lab"]);
  await page.getByLabel("Status").selectOption("In progress");
  await expect(titles).toHaveText(["Fictional upcoming quiz"]);
  await page.getByLabel("Status").selectOption("All statuses");
  await page.getByLabel("Sort by").selectOption("Deadline");
  // Open tasks come first; completed ones are collapsed below them.
  await expect(titles).toHaveText([
    "Fictional late essay",
    "Fictional upcoming quiz",
    "Fictional distant project",
  ]);
  await revealTask(page, "Fictional finished lab");
  await expect(titles).toHaveCount(4);

  await page.goto("/dashboard");
  const stat = (label: string) =>
    page
      .locator('dl[aria-label="Task statistics"] dt', { hasText: label })
      .locator("xpath=following-sibling::dd")
      .locator(".stat-value");
  await expect(stat("Due today")).toHaveText("0");
  await expect(stat("Overdue")).toHaveText("1");
  const upcoming = page.getByRole("region", { name: "Next 7 days" });
  await expect(upcoming.getByRole("listitem")).toHaveCount(1);
  await expect(upcoming).toContainText("Fictional upcoming quiz");

  await page.goto("/tasks");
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
  await expect(taskItem(other, "Fictional shared reading")).toBeVisible();
  await setCompleted(page, "Fictional shared reading", true);
  await chooseTaskAction(other, "Fictional shared reading", "Start");
  const stale = taskItem(other, "Fictional shared reading");
  await expect(stale.getByRole("alert")).toContainText("This task changed");
  await expect(taskCheckbox(other, "Fictional shared reading")).toBeChecked();
  await other.close();
  await removeTask(page, "Fictional shared reading");
});

test("task workspace reflows without horizontal scrolling", async ({ page }) => {
  await signIn(page);
  await page.goto("/tasks");
  await createTask(page, "Fictional responsive check", { deadline: klLocal(86400000) });
  for (const width of widths) {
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

async function chooseSubjectAction(page: Page, name: string, action: string) {
  await page.getByRole("button", { name: `Actions for ${name}`, exact: true }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

async function openSubjectRemoval(page: Page, name: string) {
  await chooseSubjectAction(page, name, "Remove");
  return page.getByRole("alertdialog", { name: `Remove ${name}?`, exact: true });
}

async function removeSubject(page: Page, name: string) {
  const confirm = await openSubjectRemoval(page, name);
  await confirm.getByRole("button", { name: "Confirm removal" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(subjectCard(page, name)).toHaveCount(0);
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
  await createTask(page, "Fictional lab report", { subject: "Fictional Physics" });
  await createTask(page, "Fictional essay outline", { subject: "Fictional Physics" });
  await createTask(page, "Fictional timeline", { subject: "Fictional History" });
  await createTask(page, "Fictional unsorted note");
  await expect(taskItem(page, "Fictional lab report")).toContainText(
    "Subject: Fictional Physics",
  );
  await setCompleted(page, "Fictional lab report", true);

  // Editing moves a task between subjects.
  await chooseTaskAction(page, "Fictional essay outline", "Edit");
  const edit = page.getByRole("form", { name: "Edit Fictional essay outline" });
  await edit
    .getByLabel("Subject (optional)")
    .selectOption({ label: "Fictional History" });
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(taskItem(page, "Fictional essay outline")).toContainText(
    "Subject: Fictional History",
  );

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

  await chooseSubjectAction(page, "Fictional History", "Rename");
  const renameForm = page.getByRole("form", { name: "Rename Fictional History" });
  await renameForm.getByLabel("New name").fill("Fictional World History");
  await renameForm.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Actions for Fictional World History" }),
  ).toBeFocused();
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
  const removing = await openSubjectRemoval(page, "Fictional World History");
  await expect(removing).toContainText(
    "Its 2 tasks will stay in your task list without a subject. Task history is kept.",
  );
  await removing.getByRole("button", { name: "Confirm removal" }).click();
  await expect(subjectCard(page, "Fictional World History")).toHaveCount(0);
  // The card is gone, so focus goes to the next useful control.
  await expect(page.getByLabel("Subject name")).toBeFocused();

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
  await expect(card).toBeVisible();

  await chooseSubjectAction(page, "Fictional Geography", "Rename");
  const rename = page.getByRole("form", { name: "Rename Fictional Geography" });
  await rename.locator("input[name=id]").evaluate((input, id) => {
    (input as HTMLInputElement).value = id;
  }, foreign);
  await rename.getByLabel("New name").fill("Fictional takeover");
  await rename.getByRole("button", { name: "Save name" }).click();
  await expect(rename.getByRole("alert")).toContainText("unavailable");
  await page.keyboard.press("Escape");

  const removal = await openSubjectRemoval(page, "Fictional Geography");
  await removal.locator("input[name=id]").evaluate((input, id) => {
    (input as HTMLInputElement).value = id;
  }, foreign);
  await removal.getByRole("button", { name: "Confirm removal" }).click();
  // The tampered removal reports the subject as unavailable and changes nothing.
  await expect(removal.getByRole("alert")).toContainText("unavailable");
  await page.keyboard.press("Escape");
  await expect(card).toBeVisible();

  await page.goto("/tasks");
  const form = await openAddTask(page);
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
  await page.keyboard.press("Escape");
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
    for (const width of widths) {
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
