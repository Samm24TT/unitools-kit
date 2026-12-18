import { expect, test, type APIRequestContext } from "@playwright/test";

// The credential-free fixture plays the database. The token is fictional and
// has the shape the sender issues: 43 base64url characters.
const fixture = "http://127.0.0.1:31733";
const token = "FictionalUnsubscribeToken_0123456789abcdefg";
const otherToken = "AnotherFictionalToken_0123456789abcdefghijk";

const arrange = (request: APIRequestContext) =>
  request.post(`${fixture}/__fixture/email`, {
    data: { enabled: true, unsubscribeToken: token },
  });
const state = async (request: APIRequestContext) =>
  (await (await request.get(`${fixture}/__fixture/email`)).json()) as {
    enabled: boolean;
    unsubscribeCalls: number;
  };

test.describe.configure({ mode: "serial" });
test.afterAll(async ({ request }) => {
  await request.post(`${fixture}/__fixture/email`, {
    data: { enabled: false, unsubscribeToken: null },
  });
});

test("opening an unsubscribe link changes nothing until the student confirms", async ({
  page,
  request,
}) => {
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  await arrange(request);
  const response = await page.goto(`/unsubscribe?token=${token}`);
  expect(response?.status()).toBe(200);
  expect(response?.headers()["cache-control"]).toContain("no-store");
  // The token in the URL is withheld from every request the page makes.
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
  expect(response?.headers()["x-robots-tag"]).toBe("noindex");
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await expect(
    page.getByRole("heading", {
      name: "Unsubscribe from weekly report emails",
      level: 1,
    }),
  ).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute(
    "content",
    "no-referrer",
  );
  // A GET, including a link scanner's, never unsubscribes.
  expect(await state(request)).toEqual({ enabled: true, unsubscribeCalls: 0 });

  await page.getByRole("button", { name: "Unsubscribe" }).click();
  await expect(page.getByRole("status")).toHaveText(
    /Weekly report emails are now off for the account this link was sent to/,
  );
  await expect(page.getByRole("button", { name: "Unsubscribe" })).toHaveCount(0);
  expect(await state(request)).toEqual({ enabled: false, unsubscribeCalls: 1 });
  await expect(
    page.getByRole("link", { name: "Manage email preferences in Settings" }),
  ).toHaveAttribute("href", "/settings");
  // Nothing left the application's origin, and no request carried the token
  // anywhere but the page's own action.
  for (const url of requests)
    expect(new URL(url).origin).toBe(new URL(page.url()).origin);
  await page.getByRole("link", { name: "Manage email preferences in Settings" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => document.referrer)).toBe("");
});

test("a malformed link offers no action and calls nothing", async ({ page, request }) => {
  await arrange(request);
  for (const path of [
    "/unsubscribe",
    "/unsubscribe?token=short",
    `/unsubscribe?token=${token}=`,
  ]) {
    await page.goto(path);
    await expect(page.getByText("This unsubscribe link is not valid.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Unsubscribe" })).toHaveCount(0);
  }
  expect(await state(request)).toEqual({ enabled: true, unsubscribeCalls: 0 });
});

test("a valid-looking token for no account reveals nothing", async ({
  page,
  request,
}) => {
  await arrange(request);
  await page.goto(`/unsubscribe?token=${otherToken}`);
  await page.getByRole("button", { name: "Unsubscribe" }).click();
  await expect(page.getByRole("status")).toHaveText(/unless the link has expired/);
  expect(await state(request)).toEqual({ enabled: true, unsubscribeCalls: 1 });
});

test("one-click unsubscribe accepts only POST", async ({ request }) => {
  await arrange(request);
  const get = await request.get(`/unsubscribe/one-click?token=${token}`);
  expect(get.status()).toBe(405);
  expect(get.headers().allow).toBe("POST");
  expect(await state(request)).toEqual({ enabled: true, unsubscribeCalls: 0 });

  const head = await request.head(`/unsubscribe/one-click?token=${token}`);
  expect(head.status()).toBe(405);
  expect(await head.body()).toHaveLength(0);
  expect(await state(request)).toEqual({ enabled: true, unsubscribeCalls: 0 });

  const malformed = await request.post(`/unsubscribe/one-click?token=nope`, {
    form: { "List-Unsubscribe": "One-Click" },
  });
  expect(malformed.status()).toBe(400);
  expect(await state(request)).toEqual({ enabled: true, unsubscribeCalls: 0 });

  const response = await request.post(`/unsubscribe/one-click?token=${token}`, {
    form: { "List-Unsubscribe": "One-Click" },
  });
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(response.headers()["x-robots-tag"]).toBe("noindex");
  expect(await state(request)).toEqual({ enabled: false, unsubscribeCalls: 1 });

  // Repeating it is harmless and reveals nothing.
  const again = await request.post(`/unsubscribe/one-click?token=${token}`, {
    form: { "List-Unsubscribe": "One-Click" },
  });
  expect(again.status()).toBe(200);
  expect(await state(request)).toEqual({ enabled: false, unsubscribeCalls: 2 });
});
