import { CircleUser } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";

export function AccountSummary() {
  return (
    <div className="account-summary">
      <CircleUser aria-hidden size={22} />
      <div className="sidebar-copy">
        <p>Demo student</p>
        <p className="supporting">Fictional account</p>
      </div>
    </div>
  );
}

export function PageHeading({
  title,
  description,
  aside,
}: {
  title: string;
  description: string;
  aside?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1 id="workspace-title">{title}</h1>
        <p>{description}</p>
      </div>
      {aside}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  icon,
}: {
  title: string;
  description: string;
  icon: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="stat-icon">{icon}</span>
      <h2>{title}</h2>
      <p>{description}</p>
      <Badge variant="secondary">Preview only</Badge>
    </div>
  );
}
