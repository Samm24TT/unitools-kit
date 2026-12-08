import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ApplicationShell } from "@/components/layout/application-shell";
import { resolveDestination } from "@/components/layout/navigation";
import { EmptyState, PageHeading } from "@/components/layout/presentation";
import { ThemeSelector } from "@/components/theme/theme-selector";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DashboardPreview } from "@/features/dashboard/dashboard";
import { isUiPreviewEnabled } from "@/lib/ui-preview";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function PreviewPage({
  params,
}: {
  params: Promise<{ section?: string[] }>;
}) {
  if (!isUiPreviewEnabled(process.env.ENABLE_UI_PREVIEW)) notFound();
  const { section } = await params;
  const destination = resolveDestination(section);
  if (!destination) notFound();
  const { icon: Icon } = destination;
  return (
    <ApplicationShell activeId={destination.id}>
      {destination.id === "overview" ? (
        <DashboardPreview />
      ) : (
        <>
          <PageHeading
            title={destination.label}
            description={destination.description}
            aside={
              <Badge variant="secondary" className="preview-badge">
                Fictional preview
              </Badge>
            }
          />
          <Card className="panel">
            {destination.id === "settings" ? (
              <div className="settings-panel">
                <div>
                  <h2>Appearance</h2>
                  <p className="supporting">Choose a theme for this browser.</p>
                </div>
                <ThemeSelector showLabel />
              </div>
            ) : (
              <EmptyState
                title={`${destination.label} preview`}
                description="This panel is available for evaluating the workspace layout."
                icon={<Icon size={20} aria-hidden />}
              />
            )}
          </Card>
        </>
      )}
    </ApplicationShell>
  );
}
