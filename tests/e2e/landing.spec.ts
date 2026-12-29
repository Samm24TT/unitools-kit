import { expect, test } from "@playwright/test";
import {
  backupRetentionDays,
  copyDays,
  deletionDays,
  emailRetentionDays,
  operator,
  privacyUpdated,
  product,
  securityLogHours,
} from "../../src/lib/product";

test("renders the landing page without browser or layout errors", async ({
  page,
  baseURL,
}) => {
  const browserErrors: string[] = [];
  const failedRequests: string[] = [];
  const outside: string[] = [];

  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || /hydrat/i.test(message.text()))
      browserErrors.push(message.text());
  });
  page.on("request", (request) => {
    if (new URL(request.url()).origin !== baseURL) outside.push(request.url());
  });
  page.on("requestfailed", (request) =>
    failedRequests.push(`${request.url()}: ${request.failure()?.errorText}`),
  );
  page.on("response", (response) => {
    if (response.status() >= 400)
      failedRequests.push(`HTTP ${response.status()} ${response.url()}`);
  });

  expect((await page.goto("/", { waitUntil: "load" }))?.status()).toBe(200);
  await expect(page).toHaveTitle("AnyWeek: your whole university week, in one place");
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    "content",
    product.headline,
  );
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    product.description,
  );
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);

  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { level: 1, name: product.headline }),
  ).toBeVisible();
  await expect(main.getByText("Invite-only beta")).toBeVisible();
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Sign in" }),
  ).toHaveAttribute("href", "/login");
  await expect(page.getByRole("contentinfo")).toContainText(product.tagline);
  for (const name of ["See your week", "Pick your next task", "Review your progress"])
    await expect(main.getByRole("heading", { level: 3, name })).toBeVisible();

  // The questions open from the keyboard.
  const question = main.getByText("Does it cost anything?");
  const answer = main.getByText("No. The private beta is free.");
  await expect(answer).toBeHidden();
  await question.focus();
  await page.keyboard.press("Enter");
  await expect(answer).toBeVisible();

  const layout = await page.evaluate(() => ({
    available: document.documentElement.clientWidth,
    content: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
  }));
  expect(layout.content).toBeLessThanOrEqual(layout.available);

  // Every control is at least 44 px tall on touch screens.
  if ((page.viewportSize()?.width ?? 0) < 768)
    expect(
      await page.locator("a, button, summary").evaluateAll((items) =>
        items
          .filter((item) => item.getClientRects().length)
          .filter((item) => item.getBoundingClientRect().height < 44)
          .map((item) => item.textContent),
      ),
    ).toEqual([]);
  expect(browserErrors, "browser runtime and console errors").toEqual([]);
  expect(failedRequests, "failed requests").toEqual([]);
  expect(outside, "requests to other sites").toEqual([]);
});

test("the sample week follows the report rules, saves nothing and resets", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "networkidle" });
  const storage = () =>
    page.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.cookie]));
  const before = await storage();
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));

  const sample = page.getByRole("region", { name: "A sample week" });
  const view = (name: string) => sample.getByRole("button", { name, exact: true });
  const figure = (label: string) =>
    sample.locator("dt", { hasText: label }).locator("xpath=following-sibling::dd");
  const report = async (values: string[]) => {
    await view("Report").click();
    for (const [index, label] of [
      "Tasks completed",
      "Completion rate",
      "On-time rate",
      "Overdue now",
    ].entries())
      await expect(figure(label), label).toHaveText(values[index]);
  };
  const activity = (monday: number, tuesday: number, wednesday: number) =>
    expect(sample.getByRole("figure")).toHaveAccessibleName(
      `Monday ${monday}, Tuesday ${tuesday}, Wednesday ${wednesday}, Thursday 0, Friday 0, Saturday 0, Sunday 0`,
    );

  await expect(sample).toContainText("Fictional data. Nothing you change is saved.");
  await expect(sample).toContainText("SQL quiz");
  await report(["2", "40%", "40%", "0"]);
  await activity(1, 1, 0);

  // Finishing a task before its deadline counts as on time.
  await view("Tasks").click();
  await sample.getByRole("checkbox", { name: "Complete SQL quiz" }).check();
  await report(["3", "60%", "60%", "0"]);
  await activity(1, 1, 1);

  // Reopening a past task makes it overdue but keeps its completion activity.
  await view("Tasks").click();
  const notes = sample.getByRole("checkbox", { name: "Complete Lab notes" });
  await notes.uncheck();
  await expect(sample.getByText("Overdue: Mon, 4:00 PM")).toBeVisible();
  await report(["3", "40%", "40%", "1"]);
  await activity(1, 1, 1);

  // Finishing it again is late and moves its activity to today, counted once.
  await view("Tasks").click();
  await notes.check();
  await report(["3", "60%", "40%", "0"]);
  await activity(0, 1, 2);
  await view("Tasks").click();
  await notes.uncheck();
  await notes.check();
  await report(["3", "60%", "40%", "0"]);
  await activity(0, 1, 2);

  // Reset forgets activity too, including a task that is open again.
  await view("Tasks").click();
  await notes.uncheck();
  await sample.getByRole("button", { name: "Reset" }).click();
  await report(["2", "40%", "40%", "0"]);
  await activity(1, 1, 0);

  // Phones choose a day; wider screens show the whole week.
  await view("Planner").click();
  const friday = sample.getByRole("listitem").filter({
    has: page.getByRole("heading", { name: "Friday" }),
  });
  if ((page.viewportSize()?.width ?? 0) < 768) {
    await expect(friday).toHaveCount(0);
    await sample.getByRole("button", { name: /^Friday/ }).click();
  }
  await expect(friday).toContainText("Essay draft");

  expect(requests, "requests made by the sample").toEqual([]);
  expect(await storage()).toBe(before);
});

test("the privacy notice covers what is stored, who sees it and deletion", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page).toHaveTitle("Privacy notice · AnyWeek");
  const main = page.getByRole("main");
  const malay = main.locator('section[lang="ms"]');
  const english = main.locator("section:not([lang])");
  for (const [section, level, names] of [
    [
      english,
      2,
      [
        "What we store and why",
        "Who can see it",
        "Your choices",
        "How long we keep it",
        "Questions and changes",
      ],
    ],
    [
      malay,
      3,
      [
        "Data yang kami simpan dan sebabnya",
        "Siapa yang boleh melihatnya",
        "Pilihan anda",
        "Tempoh penyimpanan",
        "Pertanyaan dan perubahan",
      ],
    ],
  ] as const)
    await expect(section.getByRole("heading", { level })).toHaveText([...names]);
  // Both languages state the same facts and offer the same requests.
  const facts = [
    operator.name,
    operator.contactEmail,
    operator.host,
    operator.emailProvider,
    "Supabase",
    "Google Drive",
    "18",
  ];
  for (const [section, own] of [
    [
      english,
      [
        `Last updated ${privacyUpdated.en}`,
        `answer within ${copyDays} days`,
        `do within ${deletionDays} days`,
        `up to ${backupRetentionDays} days`,
        `within ${emailRetentionDays} days after your account`,
        `about ${securityLogHours} hours`,
        "about six months",
        "outside Malaysia",
        "not fully anonymous",
      ],
    ],
    [
      malay,
      [
        `dikemas kini pada ${privacyUpdated.ms}`,
        `jawab dalam tempoh ${copyDays} hari`,
        `lakukan dalam tempoh ${deletionDays} hari`,
        `sehingga ${backupRetentionDays} hari`,
        `tempoh ${emailRetentionDays} hari selepas akaun`,
        `kira-kira ${securityLogHours} jam`,
        "kira-kira enam bulan",
        "di luar Malaysia",
        "tidak tanpa nama sepenuhnya",
      ],
    ],
  ] as const) {
    for (const fact of [...facts, ...own]) await expect(section).toContainText(fact);
    await expect(
      section.locator('a[href$="subject=Delete%20my%20AnyWeek%20account"]'),
    ).toHaveCount(1);
    await expect(
      section.locator('a[href$="subject=Copy%20of%20my%20AnyWeek%20data"]'),
    ).toHaveCount(1);
  }
  // It is in effect, so nothing is marked as a draft or left to fill in.
  await expect(page.locator("body")).not.toContainText(/TODO-|draft|to be confirmed/i);
  await main.getByRole("link", { name: "Baca dalam Bahasa Malaysia" }).click();
  await expect(malay.getByRole("heading", { level: 2 })).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
});
