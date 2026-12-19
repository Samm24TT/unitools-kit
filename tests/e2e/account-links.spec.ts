import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// The credential-free fixture plays the Auth service. Every token, address and
// password here is fictional. It issues "otp" sessions for verified links, as
// Supabase does, and keeps an issued access token verifying after sign-out.
const fixture = "http://127.0.0.1:31733";
const inviteHash = "FictionalInviteTokenHash0123456789abcdefghijklmnopqr";
const recoveryHash = "FictionalRecoveryTokenHash0123456789abcdefghijklmnop";
const secondHash = "FictionalSecondRecoveryHash0123456789abcdefghijklmnop";
const invitee = "invitee@example.com";
const member = "member@example.com";
const main = "fictional@example.com";
const linkError = "This link is invalid, expired or has already been used.";
const usedError = "this link has now been used";
const saved = (email: string) =>
  `Your password was saved and you are signed in as ${email}.`;

type AuthState = {
  verifyCalls: number;
  recoverRequests: string[];
  passwordChanges: string[];
  signOuts: string[];
  activeSessions: Record<string, number>;
};

const arrange = (request: APIRequestContext, data: object) =>
  request.post(`${fixture}/__fixture/auth`, { data });
const state = async (request: APIRequestContext) =>
  (await (await request.get(`${fixture}/__fixture/auth`)).json()) as AuthState;
const linkUrl = (type: string, hash: string) =>
  `/auth/confirm?type=${type}#token_hash=${hash}`;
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

async function choosePassword(page: Page, password: string, confirm = password) {
  await page.getByLabel("New password", { exact: true }).fill(password);
  await page.getByLabel("Confirm new password", { exact: true }).fill(confirm);
  await page.getByRole("button", { name: "Save password" }).click();
}

async function useLink(page: Page, type: string, hash: string, password: string) {
  // An emailed link opens a new document. Going straight to a URL that differs
  // only in its fragment would not.
  await page.goto("about:blank");
  await page.goto(linkUrl(type, hash));
  await choosePassword(page, password);
}

const alert = (page: Page) => page.getByRole("main").getByRole("alert");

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
  await expect(alert(page)).toHaveText("Password reset is unavailable. Try again later.");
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
  // The page the server built knows nothing of the token.
  expect(await scan.text()).not.toContain(inviteHash);
  await page.goto(linkUrl("invite", inviteHash));
  await expect(
    page.getByRole("heading", { name: "Accept your invitation" }),
  ).toBeVisible();
  expect((await state(request)).verifyCalls).toBe(0);

  // A rejected form must not use the link up.
  await choosePassword(page, "short");
  await expect(page.getByText("Use at least 8 characters.")).toBeVisible();
  await choosePassword(page, "invitee-first-password", "invitee-other-password");
  await expect(page.getByText("The passwords do not match.")).toBeVisible();
  expect(await state(request)).toMatchObject({ verifyCalls: 0, passwordChanges: [] });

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

  await choosePassword(page, "invitee-first-password");
  await expect(
    page.getByRole("status").filter({ hasText: saved(invitee) }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to your dashboard" })).toBeVisible();
  expect(await state(request)).toMatchObject({
    verifyCalls: 1,
    passwordChanges: [invitee],
    signOuts: ["others"],
  });

  // The new password signs the invited account in; the link is spent.
  await context.clearCookies();
  await signIn(page, invitee, "invitee-first-password");
  await expect(page).toHaveURL(/\/dashboard$/);
  await context.clearCookies();
  await useLink(page, "invite", inviteHash, "invitee-second-password");
  await expect(alert(page).filter({ hasText: linkError })).toBeVisible();
  expect((await state(request)).passwordChanges).toEqual([invitee]);
});

test("recovery replaces a password, and a refused password still uses the link", async ({
  page,
  request,
  context,
}) => {
  await send(request, recoveryHash, "recovery", member);
  await send(request, secondHash, "recovery", member);

  // Auth refuses the old password after the link was verified. The link is
  // spent, the half-made session is gone, and nothing changed.
  await useLink(page, "recovery", recoveryHash, "old-fixture-password");
  await expect(
    page.getByText("Choose a password you have not used before."),
  ).toBeVisible();
  await expect(alert(page).filter({ hasText: usedError })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Request a new password reset link" }),
  ).toBeVisible();
  expect(await state(request)).toMatchObject({
    verifyCalls: 1,
    passwordChanges: [],
    activeSessions: {},
  });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
  await useLink(page, "recovery", recoveryHash, "member-recovered-password");
  await expect(alert(page).filter({ hasText: linkError })).toBeVisible();

  // A fresh link works.
  await useLink(page, "recovery", secondHash, "member-recovered-password");
  await expect(page.getByRole("status").filter({ hasText: saved(member) })).toBeVisible();
  expect((await state(request)).passwordChanges).toEqual([member]);

  await context.clearCookies();
  await signIn(page, member, "old-fixture-password");
  await expect(alert(page)).toHaveText(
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
  await useLink(page, "recovery", recoveryHash, "member-recovered-password");
  await expect(alert(page).filter({ hasText: linkError })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Request a new password reset link" }),
  ).toBeVisible();

  // A tampered token, and a real token presented as the other type.
  await arrange(request, { reset: true });
  await send(request, recoveryHash, "recovery", member);
  await useLink(
    page,
    "recovery",
    `${recoveryHash.slice(0, -1)}x`,
    "member-recovered-password",
  );
  await expect(alert(page).filter({ hasText: linkError })).toBeVisible();
  await useLink(page, "invite", recoveryHash, "member-recovered-password");
  await expect(alert(page).filter({ hasText: linkError })).toBeVisible();
  await expect(page.getByText("Ask for a new invitation")).toBeVisible();
  expect((await state(request)).passwordChanges).toEqual([]);
  // A failed link leaves no session behind.
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);

  // The genuine link works once and then fails, even in a fresh browser.
  await useLink(page, "recovery", recoveryHash, "member-recovered-password");
  await expect(page.getByRole("status").filter({ hasText: saved(member) })).toBeVisible();
  await context.clearCookies();
  await useLink(page, "recovery", recoveryHash, "member-another-password");
  await expect(alert(page).filter({ hasText: linkError })).toBeVisible();
  expect((await state(request)).passwordChanges).toEqual([member]);

  // Unsupported or incomplete links offer no form and reach nothing.
  const before = (await state(request)).verifyCalls;
  for (const path of [
    linkUrl("signup", recoveryHash),
    linkUrl("magiclink", recoveryHash),
    "/auth/confirm?type=recovery",
    "/auth/confirm?type=recovery#token_hash=short",
    // A token in the query would reach request logs, so it is not accepted.
    `/auth/confirm?type=recovery&token_hash=${recoveryHash}`,
    "/auth/confirm",
  ]) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: "This link cannot be used" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Save password" })).toHaveCount(0);
  }
  expect((await state(request)).verifyCalls).toBe(before);
});

test("no existing session can change a password without the link", async ({
  page,
  request,
  context,
}) => {
  // There is no page that takes a new password for the signed-in session.
  for (const path of ["/auth/set-password", "/auth/password"]) {
    expect((await request.get(path, { maxRedirects: 0 })).status()).toBe(404);
  }

  // A signed-in student who submits a link form with a token that is not a
  // verified link changes nothing, for themself or anyone else.
  await signIn(page, main, "fixture-password");
  await expect(page).toHaveURL(/\/dashboard$/);
  await useLink(page, "recovery", recoveryHash, "main-new-password");
  await expect(alert(page).filter({ hasText: linkError })).toBeVisible();
  expect((await state(request)).passwordChanges).toEqual([]);
  await context.clearCookies();
  await signIn(page, main, "fixture-password");
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("saving a password signs out the account's other sessions", async ({
  page,
  request,
  browser,
}) => {
  const baseURL = test.info().project.use.baseURL;
  const other = await browser.newContext({ baseURL });
  const otherPage = await other.newPage();
  await signIn(otherPage, member, "old-fixture-password");
  await expect(otherPage).toHaveURL(/\/dashboard$/);
  expect((await state(request)).activeSessions).toEqual({ [member]: 1 });

  await send(request, recoveryHash, "recovery", member);
  await useLink(page, "recovery", recoveryHash, "member-recovered-password");
  await expect(page.getByRole("status").filter({ hasText: saved(member) })).toBeVisible();
  // Only the session the link created is left. The other browser's session was
  // revoked, although an access token it already holds verifies until it expires.
  expect(await state(request)).toMatchObject({
    signOuts: ["others"],
    activeSessions: { [member]: 1 },
  });
  await other.close();
});

test("a link signs in its own account, never the one already signed in", async ({
  page,
  request,
  context,
}) => {
  await signIn(page, main, "fixture-password");
  await expect(page).toHaveURL(/\/dashboard$/);
  await send(request, recoveryHash, "recovery", member);
  await useLink(page, "recovery", recoveryHash, "member-recovered-password");
  await expect(page.getByRole("status").filter({ hasText: saved(member) })).toBeVisible();
  await expect(page.getByText(main)).toHaveCount(0);
  expect((await state(request)).passwordChanges).toEqual([member]);

  // The signed-in account's own password is untouched.
  await context.clearCookies();
  await signIn(page, main, "fixture-password");
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("the token reaches the server only in the submitted form", async ({
  page,
  request,
}) => {
  await send(request, secondHash, "recovery", member);
  const seen: string[] = [];
  let posts = 0;
  page.on("request", (made) => {
    // Playwright reports the fragment too, but HTTP never sends it.
    const sent = made.url().split("#")[0] + JSON.stringify(made.headers());
    if (sent.includes(secondHash)) seen.push(sent);
    if (made.method() === "POST" && made.postData()?.includes(secondHash)) posts += 1;
  });
  // A second link opened in the same tab replaces the first one's form.
  await page.goto(linkUrl("recovery", recoveryHash));
  await page.getByLabel("New password", { exact: true }).fill("left-from-first-link");
  await page.goto(linkUrl("recovery", secondHash));
  await expect(page.getByLabel("New password", { exact: true })).toHaveValue("");
  await choosePassword(page, "member-recovered-password");
  await expect(page.getByRole("status").filter({ hasText: saved(member) })).toBeVisible();
  await page.getByRole("link", { name: "Go to your dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(posts).toBe(1);
  expect(seen).toEqual([]);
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
