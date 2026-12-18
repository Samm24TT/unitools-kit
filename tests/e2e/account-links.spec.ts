import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// The credential-free fixture plays the Auth service. Every token, address and
// password here is fictional.
const fixture = "http://127.0.0.1:31733";
const inviteHash = "FictionalInviteTokenHash0123456789abcdefghijklmnopqr";
const recoveryHash = "FictionalRecoveryTokenHash0123456789abcdefghijklmnop";
const invitee = "invitee@example.com";
const member = "member@example.com";
const linkError = "This link is invalid, expired or has already been used.";

type AuthState = {
  verifyCalls: number;
  recoverRequests: string[];
  passwordChanges: string[];
  signOuts: string[];
};

const arrange = (request: APIRequestContext, data: object) =>
  request.post(`${fixture}/__fixture/auth`, { data });
const state = async (request: APIRequestContext) =>
  (await (await request.get(`${fixture}/__fixture/auth`)).json()) as AuthState;
const linkUrl = (type: string, hash: string) =>
  `/auth/confirm?type=${type}&token_hash=${hash}`;
const send = (
  request: APIRequestContext,
  tokenHash: string,
  type: "invite" | "recovery",
  email: string,
  extra: object = {},
) => arrange(request, { links: [{ tokenHash, type, email, ...extra }] });

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function openLink(page: Page, type: string, hash: string) {
  await page.goto(linkUrl(type, hash));
  await page.getByRole("button", { name: "Continue" }).click();
}

async function choosePassword(page: Page, password: string, confirm = password) {
  await page.getByLabel("New password", { exact: true }).fill(password);
  await page.getByLabel("Confirm new password", { exact: true }).fill(confirm);
  await page.getByRole("button", { name: "Save password" }).click();
}

test.describe.configure({ mode: "serial" });
test.beforeEach(async ({ request }) => {
  await arrange(request, { reset: true });
});
test.afterAll(async ({ request }) => {
  await arrange(request, { reset: true });
});

test("sign-in links to password recovery", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await page.getByRole("link", { name: "Back to sign in" }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test("reset requests answer alike for every address and send no destination", async ({
  page,
  request,
}) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill("not-an-address");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  expect((await state(request)).recoverRequests).toEqual([]);

  const answers: string[] = [];
  for (const [address, mode] of [
    [member, "ok"],
    ["stranger@example.com", "ok"],
    [member, "rate_limited"],
  ]) {
    await arrange(request, { recoverMode: mode });
    await page.goto("/forgot-password");
    await page.getByLabel("Email").fill(address);
    await page.getByRole("button", { name: "Send reset link" }).click();
    const answer = page.getByText("If an account exists for that email address");
    await expect(answer).toBeVisible();
    answers.push((await answer.textContent()) ?? "");
    await expect(page.getByRole("link", { name: "Back to sign in" })).toBeVisible();
  }
  expect(new Set(answers).size).toBe(1);
  expect((await state(request)).recoverRequests).toEqual([
    member,
    "stranger@example.com",
    member,
  ]);

  // Only a failure to reach Auth, which no address can cause, is reported.
  await arrange(request, { recoverMode: "down" });
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(member);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Password reset is unavailable. Try again later.",
  );
});

test("an invitation sets a first password and a scanner cannot use the link", async ({
  page,
  request,
  context,
}) => {
  await send(request, inviteHash, "invite", invitee);

  // A mail scanner opens the link with GET. Nothing may be verified.
  const scan = await request.get(linkUrl("invite", inviteHash));
  expect(scan.status()).toBe(200);
  expect(scan.headers()["referrer-policy"]).toBe("no-referrer");
  expect(scan.headers()["x-robots-tag"]).toBe("noindex");
  expect(scan.headers()["cache-control"]).toContain("no-store");
  await page.goto(linkUrl("invite", inviteHash));
  await expect(
    page.getByRole("heading", { name: "Accept your invitation" }),
  ).toBeVisible();
  expect((await state(request)).verifyCalls).toBe(0);

  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/auth\/set-password$/);
  await expect(page.getByRole("heading", { name: "Choose a password" })).toBeVisible();
  await expect(page.getByText(invitee)).toBeVisible();
  expect((await state(request)).verifyCalls).toBe(1);

  await choosePassword(page, "short");
  await expect(page.getByText("Use at least 8 characters.")).toBeVisible();
  await choosePassword(page, "invitee-first-password", "invitee-other-password");
  await expect(page.getByText("The passwords do not match.")).toBeVisible();
  expect((await state(request)).passwordChanges).toEqual([]);

  const first = page.getByLabel("New password", { exact: true });
  const second = page.getByLabel("Confirm new password", { exact: true });
  await first.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Show passwords" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(first).toHaveAttribute("type", "text");
  await expect(second).toHaveAttribute("type", "text");
  await page.keyboard.press("Space");
  await expect(first).toHaveAttribute("type", "password");

  const linkSession = await context.cookies();
  await choosePassword(page, "invitee-first-password");
  await expect(page.getByRole("heading", { name: "Password saved" })).toBeVisible();
  // Other sessions end, then the link session is replaced by an ordinary one.
  expect(await state(request)).toMatchObject({
    passwordChanges: [invitee],
    signOuts: ["others", "local"],
  });

  // The permission works once: the new session has none.
  await page.goto("/auth/set-password");
  await expect(
    page.getByRole("heading", { name: "Open your emailed link" }),
  ).toBeVisible();
  await expect(page.getByLabel("New password", { exact: true })).toHaveCount(0);

  // A copy of the link session, replayed, no longer works at all.
  const ordinary = await context.cookies();
  await context.clearCookies();
  await context.addCookies(linkSession);
  await page.goto("/auth/set-password");
  await expect(page).toHaveURL(/\/login$/);
  await context.clearCookies();
  await context.addCookies(ordinary);

  // The new password signs the invited account in; the link is spent.
  await context.clearCookies();
  await signIn(page, invitee, "invitee-first-password");
  await expect(page).toHaveURL(/\/dashboard$/);
  await context.clearCookies();
  await openLink(page, "invite", inviteHash);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(linkError);
});

test("recovery replaces a password and rejects the one it replaced", async ({
  page,
  request,
  context,
}) => {
  await send(request, recoveryHash, "recovery", member);
  await openLink(page, "recovery", recoveryHash);
  await expect(page).toHaveURL(/\/auth\/set-password$/);

  await choosePassword(page, "old-fixture-password");
  await expect(
    page.getByText("Choose a password you have not used before."),
  ).toBeVisible();
  expect((await state(request)).passwordChanges).toEqual([]);

  await choosePassword(page, "member-recovered-password");
  await expect(page.getByRole("heading", { name: "Password saved" })).toBeVisible();
  expect((await state(request)).passwordChanges).toEqual([member]);

  await context.clearCookies();
  await signIn(page, member, "old-fixture-password");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Sign-in failed. Check your email and password and try again.",
  );
  await signIn(page, member, "member-recovered-password");
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("expired, reused, tampered and mismatched links all fail the same way", async ({
  page,
  request,
  context,
}) => {
  await send(request, recoveryHash, "recovery", member, { expired: true });
  await openLink(page, "recovery", recoveryHash);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(linkError);
  await expect(
    page.getByRole("link", { name: "Request a new password reset link" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/auth\/confirm/);

  // A tampered token, and a real token presented as the other type.
  await arrange(request, { reset: true });
  await send(request, recoveryHash, "recovery", member);
  const tampered = `${recoveryHash.slice(0, -1)}x`;
  await openLink(page, "recovery", tampered);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(linkError);
  await openLink(page, "invite", recoveryHash);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(linkError);
  await expect(page.getByText("Ask for a new invitation")).toBeVisible();
  expect((await state(request)).passwordChanges).toEqual([]);

  // The genuine link works once and then fails, even in a fresh browser.
  await openLink(page, "recovery", recoveryHash);
  await expect(page).toHaveURL(/\/auth\/set-password$/);
  await context.clearCookies();
  await openLink(page, "recovery", recoveryHash);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(linkError);

  // Unsupported or incomplete links offer no action and reach nothing.
  const before = (await state(request)).verifyCalls;
  for (const path of [
    linkUrl("signup", recoveryHash),
    linkUrl("magiclink", recoveryHash),
    "/auth/confirm?type=recovery",
    "/auth/confirm?type=recovery&token_hash=short",
    "/auth/confirm",
  ]) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: "This link cannot be used" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(0);
  }
  expect((await state(request)).verifyCalls).toBe(before);
});

test("only the session an emailed link verified may choose a password", async ({
  page,
  request,
  context,
}) => {
  // Anonymous visitors are sent to sign in.
  const anonymous = await request.get("/auth/set-password", { maxRedirects: 0 });
  expect(anonymous.status()).toBe(307);
  expect(anonymous.headers().location).toBe("/login");
  expect(anonymous.headers()["cache-control"]).toContain("no-store");

  // An ordinary sign-in cannot change the password without the current one.
  await signIn(page, "fictional@example.com", "fixture-password");
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/auth/set-password");
  await expect(
    page.getByRole("heading", { name: "Open your emailed link" }),
  ).toBeVisible();
  await expect(page.getByLabel("New password", { exact: true })).toHaveCount(0);

  // A cookie claiming the permission, as an earlier design used, grants nothing.
  await context.addCookies([
    {
      name: "unitools-password-setup",
      value: "fixture-session-main",
      domain: "127.0.0.1",
      path: "/auth",
    },
  ]);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Open your emailed link" }),
  ).toBeVisible();
  await expect(page.getByLabel("New password", { exact: true })).toHaveCount(0);
  await context.clearCookies();

  // The permission belongs to the session the link signed in: after a new
  // sign-in it no longer applies.
  await send(request, recoveryHash, "recovery", member);
  await openLink(page, "recovery", recoveryHash);
  await expect(page.getByRole("heading", { name: "Choose a password" })).toBeVisible();
  await context.clearCookies({ name: /^sb-/ });
  await signIn(page, member, "old-fixture-password");
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/auth/set-password");
  await expect(
    page.getByRole("heading", { name: "Open your emailed link" }),
  ).toBeVisible();
  expect((await state(request)).passwordChanges).toEqual([]);
});

test("a link signs in its own account, never the one already signed in", async ({
  page,
  request,
  context,
}) => {
  await signIn(page, "fictional@example.com", "fixture-password");
  await expect(page).toHaveURL(/\/dashboard$/);
  await send(request, recoveryHash, "recovery", member);
  await openLink(page, "recovery", recoveryHash);
  await expect(page.getByRole("heading", { name: "Choose a password" })).toBeVisible();
  await expect(page.getByText(member)).toBeVisible();
  await expect(page.getByText("fictional@example.com")).toHaveCount(0);
  await choosePassword(page, "member-recovered-password");
  await expect(page.getByRole("heading", { name: "Password saved" })).toBeVisible();
  expect((await state(request)).passwordChanges).toEqual([member]);

  // The signed-in account's own password is untouched.
  await context.clearCookies();
  await signIn(page, "fictional@example.com", "fixture-password");
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("link pages keep the token private and reflow on narrow screens", async ({
  page,
  request,
}) => {
  await send(request, inviteHash, "invite", invitee);
  const outside: string[] = [];
  page.on("request", (made) => {
    if (
      new URL(made.url()).origin !== new URL(page.url()).origin &&
      page.url() !== "about:blank"
    )
      outside.push(made.url());
  });
  for (const width of [320, 360, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["/forgot-password", linkUrl("invite", inviteHash)]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }
  expect(outside).toEqual([]);

  const forgot = await request.get("/forgot-password");
  expect(forgot.headers()["referrer-policy"]).toBe("no-referrer");
  expect(forgot.headers()["x-robots-tag"]).toBe("noindex");
  expect(forgot.headers()["cache-control"]).toContain("no-store");

  // Leaving the link page sends no referrer, so the token cannot follow.
  await page.goto(linkUrl("invite", inviteHash));
  await page.getByRole("link", { name: "Back to sign in" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => document.referrer)).toBe("");
});

test("the permission to choose a password lasts fifteen minutes from the link", async ({
  page,
  request,
}) => {
  await send(request, recoveryHash, "recovery", member);
  await arrange(request, { linkAgeSeconds: 901 });
  await openLink(page, "recovery", recoveryHash);
  await expect(page).toHaveURL(/\/auth\/set-password$/);
  await expect(
    page.getByRole("heading", { name: "Open your emailed link" }),
  ).toBeVisible();
  await expect(page.getByLabel("New password", { exact: true })).toHaveCount(0);

  // A link used a few minutes ago still works.
  await arrange(request, { reset: true });
  await send(request, recoveryHash, "recovery", member);
  await arrange(request, { linkAgeSeconds: 840 });
  await page.context().clearCookies();
  await openLink(page, "recovery", recoveryHash);
  await expect(page.getByRole("heading", { name: "Choose a password" })).toBeVisible();
});
