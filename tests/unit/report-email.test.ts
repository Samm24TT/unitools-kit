import { describe, expect, it } from "vitest";
import {
  REPORT_EMAIL_TEMPLATE_VERSION,
  escapeHtml,
  parseReportEmailPayload,
  renderReportEmail,
  sampleReportEmailPayloads,
  trustedUrl,
} from "@/lib/report-email";

const appUrl = "https://app.example.test";
const unsubscribeUrl = "https://project.example.test/functions/v1/unsubscribe?token=abc";
const week = sampleReportEmailPayloads.week;
const empty = sampleReportEmailPayloads.empty;
const render = (payload: unknown = week, extra: { unsubscribeUrl?: string } = {}) =>
  renderReportEmail({ payload, appUrl, ...extra });

describe("weekly report email rendering", () => {
  it("renders the finalized totals in HTML and plain text", () => {
    const email = render(week, { unsubscribeUrl });
    expect(email.templateVersion).toBe(REPORT_EMAIL_TEMPLATE_VERSION);
    expect(email.subject).toBe("Your UniTools Kit weekly report: 14 Dec – 20 Dec 2026");
    for (const part of [email.html, email.text]) {
      expect(part).toContain("UniTools Kit");
      expect(part).toContain("Week of 14 Dec – 20 Dec 2026");
      expect(part).toContain("4 of 6 due tasks completed, 3 on time");
      expect(part).toContain("66.7%");
      expect(part).toContain("50%");
      expect(part).toContain("Asia/Kuala_Lumpur");
    }
    expect(email.text).toContain("Tasks completed: 5");
    expect(email.text).toContain("Overdue at period end: 2");
    expect(email.text).toContain(
      "View your full report (sign-in required): https://app.example.test/reports?period=2026-12-13T16%3A00%3A00.000Z",
    );
    expect(email.text).toContain(
      "Manage email preferences: https://app.example.test/settings",
    );
    expect(email.text).toContain(`Unsubscribe: ${unsubscribeUrl}`);
    expect(email.headers).toEqual({
      "X-UniTools-Template": "report-email-1",
      "List-Unsubscribe": `<${unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
  });

  it("shows N/A rates and explains them when nothing was due", () => {
    const email = render(empty);
    expect(email.text).toContain("Completion rate: N/A");
    expect(email.text).toContain("On-time rate: N/A");
    expect(email.text).toContain("No tasks were due in this period.");
    expect(email.text).toContain("N/A means no tasks were due");
    // A 160-hour period after a timezone change is labelled honestly.
    expect(email.text).toContain("Period of 7 Dec – 13 Dec 2026");
    expect(email.text).toContain("This period lasts 160 hours");
  });

  it("points to Settings when no unsubscribe link has been issued", () => {
    const email = render();
    expect(email.headers).toEqual({ "X-UniTools-Template": "report-email-1" });
    expect(email.text).toContain("turn off weekly emails in Settings");
    expect(email.text).not.toContain("Unsubscribe:");
  });

  it("renders identical output for identical inputs", () => {
    expect(render(week, { unsubscribeUrl })).toEqual(render(week, { unsubscribeUrl }));
    // Key order in the stored payload does not change the output.
    const reordered = Object.fromEntries(Object.entries(week).reverse());
    expect(render(reordered)).toEqual(render(week));
  });

  it("is self-contained: no images, scripts, tracking or remote styles", () => {
    const { html } = render(week, { unsubscribeUrl });
    expect(html).not.toMatch(
      /<img|<script|<link|<iframe|url\(|@import|background-image/i,
    );
    const links = [...html.matchAll(/href="([^"]+)"/g)].map(([, href]) => href);
    expect(links).toEqual([
      "https://app.example.test/reports?period=2026-12-13T16%3A00%3A00.000Z",
      "https://app.example.test/settings",
      "https://project.example.test/functions/v1/unsubscribe?token=abc",
    ]);
    // Narrow clients: a fluid single column with a 560px cap.
    expect(html).toContain('name="viewport"');
    expect(html).toContain("max-width:560px;width:100%");
    expect(html).toContain(
      "font-family:Poppins, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    );
  });
});

describe("payload validation", () => {
  it("accepts only the stored version 1 totals", () => {
    expect(parseReportEmailPayload(week)).toMatchObject({
      due: 6,
      completionRate: 0.6667,
    });
    expect(parseReportEmailPayload({ ...week, version: 2 })).toBeNull();
    expect(parseReportEmailPayload({ ...week, due_completed: 7 })).toBeNull();
    expect(parseReportEmailPayload({ ...week, completion_rate: 0.9 })).toBeNull();
    expect(parseReportEmailPayload({ ...empty, completion_rate: 0 })).toBeNull();
    expect(
      parseReportEmailPayload({ ...week, reporting_timezone: "<b>Zone</b>" }),
    ).toBeNull();
    expect(parseReportEmailPayload({ ...week, local_end_date: "2026-12-32" })).toBeNull();
    expect(parseReportEmailPayload(null)).toBeNull();
  });

  it("refuses payloads carrying student-entered text", () => {
    for (const extra of [
      { task_title: "Fictional essay <script>" },
      { subject_name: "Fictional Algebra" },
      { subject_activity: [] },
    ])
      expect(() => render({ ...week, ...extra })).toThrow("payload failed validation");
  });
});

describe("links and escaping", () => {
  it("accepts only HTTPS or loopback HTTP URLs without credentials", () => {
    expect(trustedUrl("https://app.example.test")).not.toBeNull();
    expect(trustedUrl("http://localhost:3000")).not.toBeNull();
    for (const bad of [
      "http://app.example.test",
      "javascript:alert(1)",
      "https://user:pass@app.example.test",
      "https://app.example.test/#fragment",
      "not a url",
    ])
      expect(trustedUrl(bad)).toBeNull();
    expect(() =>
      renderReportEmail({ payload: week, appUrl: "javascript:alert(1)" }),
    ).toThrow();
    expect(() =>
      renderReportEmail({ payload: week, appUrl: "https://app.example.test/path" }),
    ).toThrow();
    expect(() =>
      render(week, { unsubscribeUrl: "http://evil.example.test/u" }),
    ).toThrow();
  });

  it("names a separate one-click endpoint only in the List-Unsubscribe header", () => {
    const page = "https://app.example.test/unsubscribe?token=abc";
    const oneClick = "https://app.example.test/unsubscribe/one-click?token=abc";
    const email = renderReportEmail({
      payload: week,
      appUrl,
      unsubscribeUrl: page,
      oneClickUnsubscribeUrl: oneClick,
    });
    expect(email.headers["List-Unsubscribe"]).toBe(`<${oneClick}>`);
    expect(email.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(email.text).toContain(`Unsubscribe: ${page}`);
    expect(email.text).not.toContain(oneClick);
    expect(email.html).not.toContain("one-click");
    // The visible email is identical to one rendered with only the page link.
    const pageOnly = renderReportEmail({ payload: week, appUrl, unsubscribeUrl: page });
    expect(email.html).toBe(pageOnly.html);
    expect(email.text).toBe(pageOnly.text);
    expect(() =>
      renderReportEmail({ payload: week, appUrl, oneClickUnsubscribeUrl: oneClick }),
    ).toThrow();
    expect(() =>
      renderReportEmail({
        payload: week,
        appUrl,
        unsubscribeUrl: page,
        oneClickUnsubscribeUrl: "http://evil.example.test/u",
      }),
    ).toThrow();
  });

  it("escapes every dynamic value placed in HTML", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;",
    );
    const { html } = render(week, {
      unsubscribeUrl: `https://project.example.test/u?a=1&b="2"<x>`,
    });
    expect(html).toContain("https://project.example.test/u?a=1&amp;b=%222%22%3Cx%3E");
    expect(html).not.toContain('"2"<x>');
  });
});
