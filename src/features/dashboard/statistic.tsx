import { Card } from "@/components/ui/card";

/** One labeled figure inside a `dl`. */
export function Statistic({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string | number;
  detail?: string;
  tone?: "error";
}) {
  return (
    <Card className="stat-card" data-tone={tone}>
      <dt className="font-medium">{label}</dt>
      <dd>
        <span className="stat-value block">{value}</span>
        {detail && <span className="supporting block">{detail}</span>}
      </dd>
    </Card>
  );
}
