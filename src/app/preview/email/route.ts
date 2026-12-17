import { renderReportEmail, sampleReportEmailPayloads } from "@/lib/report-email";
import { isUiPreviewEnabled } from "@/lib/ui-preview";

export const dynamic = "force-dynamic";

/**
 * Local preview of the weekly report email with fictional data. Server-gated
 * like the rest of /preview: it returns 404 unless ENABLE_UI_PREVIEW=true.
 *   ?sample=week|empty   which fictional payload to render
 *   ?format=html|text    the HTML or plain-text part
 */
export async function GET(request: Request) {
  if (!isUiPreviewEnabled(process.env.ENABLE_UI_PREVIEW))
    return new Response("Not found", { status: 404 });
  const url = new URL(request.url);
  const sample = url.searchParams.get("sample") === "empty" ? "empty" : "week";
  const format = url.searchParams.get("format") === "text" ? "text" : "html";
  const email = renderReportEmail({
    payload: sampleReportEmailPayloads[sample],
    appUrl: "http://localhost:3000",
    unsubscribeUrl: "http://localhost:3000/unsubscribe-preview",
  });
  return new Response(format === "text" ? email.text : email.html, {
    headers: {
      "content-type": `${format === "text" ? "text/plain" : "text/html"}; charset=utf-8`,
      "cache-control": "private, no-store",
      // The email needs nothing but its own inline styles.
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
      "x-robots-tag": "noindex",
    },
  });
}
