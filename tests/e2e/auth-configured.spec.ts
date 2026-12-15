import { expect, test } from "@playwright/test";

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
