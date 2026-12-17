import { expect, test, type Page } from "@playwright/test";

// The default auth app server (41734) runs without email delivery; the same
// credential-free fixture also backs a server with delivery configured.
// Cookies are shared across ports on 127.0.0.1, so one sign-in covers both.
const configured = "http://127.0.0.1:41735";
const fixture = "http://127.0.0.1:41733";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill("fictional@example.com");
  await page.getByLabel("Password", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

const control = (page: Page, body: Record<string, unknown>) =>
  page.request.post(`${fixture}/__fixture/email`, { data: body });
const resetEmail = (page: Page) =>
  control(page, {
    enabled: false,
    failProfileUpdates: false,
    delivery: { status: "accepted" },
  });

const emailCard = (page: Page) =>
  page
    .locator("[data-slot=card]")
    .filter({ has: page.getByRole("heading", { name: "Weekly report emails" }) });
const deliveryCard = (page: Page) =>
  page
    .locator("[data-slot=card]")
    .filter({ has: page.getByRole("heading", { name: "Email delivery" }) });

test("settings require a verified session and send private redirects", async ({
  request,
}) => {
  for (const base of ["", configured]) {
    const response = await request.get(`${base}/settings`, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toBe("/login");
    expect(response.headers()["cache-control"]).toContain("no-store");
  }
});

test("settings show the account and keep enrollment closed until delivery is set up", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Workspace navigation" })
      .getByRole("link", { name: "Settings" }),
  ).toHaveAttribute("aria-current", "page");
  const account = page.getByRole("definition");
  await expect(account).toHaveText(["fictional@example.com", "Asia/Kuala_Lumpur"]);
  await expect(
    page.getByRole("main").getByRole("button", { name: "Appearance" }),
  ).toBeVisible();

  const card = emailCard(page);
  await expect(card).toContainText("Monday at about 8 AM in your reporting timezone");
  await expect(card).toContainText("totals only");
  await expect(card).toContainText("never includes task titles");
  await expect(card).toContainText("Resend, a third-party email provider");
  await expect(card.getByText("Off", { exact: true })).toBeVisible();
  await expect(card).toContainText(
    "Email delivery is not set up yet, so no emails will be sent.",
  );
  const turnOn = card.getByRole("button", { name: "Turn on weekly emails" });
  await expect(turnOn).toBeDisabled();
  await expect(turnOn).toHaveAccessibleDescription(/not set up yet/);

  await page.goto("/reports");
  const delivery = deliveryCard(page);
  await expect(delivery).toContainText("Not configured");
  await expect(delivery).toContainText("Weekly emails: off");
  await expect(delivery).toContainText("no report emails are sent");
  await delivery.getByRole("link", { name: "Manage email preferences" }).click();
  await expect(page).toHaveURL(/\/settings$/);
});

test("the weekly email preference persists, reports failures and can always be turned off", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page);
  try {
    await page.goto(`${configured}/settings`);
    let card = emailCard(page);
    await expect(card).not.toContainText("not set up yet");
    await card.getByRole("button", { name: "Turn on weekly emails" }).click();
    await expect(card.getByRole("status")).toHaveText("Weekly emails turned on.");
    await expect(card.getByText("On", { exact: true })).toBeVisible();
    await expect(card.getByText(/^Turned on /)).toBeVisible();
    await page.reload();
    card = emailCard(page);
    await expect(card.getByText("On", { exact: true })).toBeVisible();

    // Reports show configuration, the preference and this report's email,
    // never treating provider acceptance as delivery.
    await page.goto(`${configured}/reports`);
    await expect(deliveryCard(page)).toContainText("Set up");
    await expect(deliveryCard(page)).toContainText("Weekly emails: on");
    await page
      .getByRole("navigation", { name: "Report periods" })
      .getByRole("link", { name: "Previous period" })
      .click();
    await expect(page.getByText("Final", { exact: true })).toBeVisible();
    await expect(deliveryCard(page)).toContainText(
      "This report's email: Sent to email provider.",
    );
    await expect(deliveryCard(page)).toContainText("has not been confirmed");
    await control(page, { delivery: { status: "delivered" } });
    await page.reload();
    await expect(deliveryCard(page)).toContainText("This report's email: Delivered.");
    await expect(deliveryCard(page)).not.toContainText(/[0-9a-f]{8}-[0-9a-f]{4}-/);

    // A failed save is reported and leaves the preference unchanged.
    await control(page, { failProfileUpdates: true });
    await page.goto(`${configured}/settings`);
    card = emailCard(page);
    await card.getByRole("button", { name: "Turn off weekly emails" }).click();
    await expect(card.getByRole("alert")).toHaveText(
      "Your email preference could not be saved. Please try again.",
    );
    await expect(card.getByText("On", { exact: true })).toBeVisible();
    await control(page, { failProfileUpdates: false });

    // With delivery not configured, an opted-in student can still opt out.
    await page.goto("/settings");
    card = emailCard(page);
    await expect(card).toContainText("You can still turn weekly emails off.");
    await card.getByRole("button", { name: "Turn off weekly emails" }).click();
    await expect(card.getByRole("status")).toHaveText("Weekly emails turned off.");
    await expect(card.getByText("Off", { exact: true })).toBeVisible();
    await expect(
      card.getByRole("button", { name: "Turn on weekly emails" }),
    ).toBeDisabled();
  } finally {
    await resetEmail(page);
  }
});

test("settings layout, navigation, keyboard and themes work across widths", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page);
  await page.goto("/settings");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator(`html.${colorScheme}`)).toBeVisible();
    for (const width of [320, 360, 375, 390, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(
        page.getByRole("heading", { name: "Weekly report emails" }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }

  // Light, Dark and System, chosen with the keyboard.
  await page.setViewportSize({ width: 1280, height: 900 });
  const appearance = page.getByRole("main").getByRole("button", { name: "Appearance" });
  const choose = async (name: string) => {
    await appearance.focus();
    await page.keyboard.press("Enter");
    const item = page.getByRole("menuitemradio", { name });
    await expect(item).toBeVisible();
    await item.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menu")).toHaveCount(0);
  };
  await page.emulateMedia({ colorScheme: "light" });
  await choose("Dark");
  await expect(page.locator("html.dark")).toBeVisible();
  await choose("Light");
  await expect(page.locator("html.light")).toBeVisible();
  await choose("System");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html.dark")).toBeVisible();
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html.light")).toBeVisible();

  // Mobile: Settings lives in the More sheet next to Subjects.
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto("/dashboard");
  const mobile = page.getByRole("navigation", { name: "Mobile navigation" });
  const tops = await mobile
    .locator(":scope > a, :scope > button")
    .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
  expect(tops).toHaveLength(5);
  await mobile.getByRole("button", { name: "More" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("link")).toHaveText(["Subjects", "Settings"]);
  await sheet.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(mobile.getByRole("button", { name: "More" })).toHaveAttribute(
    "data-current",
    "true",
  );
  await page.setViewportSize({ width: 1280, height: 900 });
});
