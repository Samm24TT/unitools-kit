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
  await expect(page.getByRole("heading", { name: "Nothing to show yet" })).toBeVisible();
  await expect(page.getByText("Demo account")).toHaveCount(0);
  await page.goto("/login");
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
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
