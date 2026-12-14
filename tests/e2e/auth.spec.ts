import { expect, test } from "@playwright/test";

test("private routes fail closed and ignore external return destinations", async ({
  page,
  request,
}) => {
  const response = await request.get("/dashboard?next=https://example.com", {
    maxRedirects: 0,
  });
  expect(response.status()).toBe(307);
  expect(response.headers().location).toBe("/login");
  expect(response.headers()["cache-control"]).toContain("no-store");
  await page.goto("/login?next=https://example.com");
  await page.getByLabel("Email").fill("fictional@example.com");
  await page.getByLabel("Password", { exact: true }).fill("fictional-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Sign-in is unavailable. Try again later.",
  );
  await expect(page).toHaveURL(/\/login\?/);
});

test("login controls support keyboard validation and narrow layouts", async ({
  page,
}) => {
  for (const width of [320, 360, 375, 390, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  const password = page.getByLabel("Password", { exact: true });
  await password.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Show password" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(password).toHaveAttribute("type", "text");
  await page.keyboard.press("Space");
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await expect(password).toHaveAttribute("aria-invalid", "true");
});
