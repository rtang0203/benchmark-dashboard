"use client";

import type { TenantData, LapsedBucket } from "@/lib/types";
import KpiTile from "@/components/ui/KpiTile";
import { formatCurrency } from "@/lib/format";

function findBucket(lapsed: LapsedBucket[], bucket: LapsedBucket["bucket"]) {
  return lapsed.find((b) => b.bucket === bucket) ?? { patientCount: 0, priorYearSpend: 0 };
}

export default function RetentionTab({ tenant }: { tenant: TenantData }) {
  if (tenant.lapsed.length === 0 && tenant.retentionCohorts.length === 0) {
    return <p className="text-sm text-ink-faint">No data yet.</p>;
  }

  const b90 = findBucket(tenant.lapsed, "90_179");
  const b180 = findBucket(tenant.lapsed, "180_364");
  const b365 = findBucket(tenant.lapsed, "365_plus");

  return (
    <>
      <div className="grid grid-cols-3 gap-4 mb-4">
        <KpiTile label="Lapsed 90–179 days" value={String(b90.patientCount)}>
          <p className="text-xs text-ink-faint mt-1">{formatCurrency(b90.priorYearSpend)} prior-year spend</p>
        </KpiTile>
        <KpiTile label="Lapsed 180–364 days" value={String(b180.patientCount)}>
          <p className="text-xs text-ink-faint mt-1">{formatCurrency(b180.priorYearSpend)} prior-year spend</p>
        </KpiTile>
        <KpiTile label="Lapsed 365+ days" value={String(b365.patientCount)}>
          <p className="text-xs text-ink-faint mt-1">{formatCurrency(b365.priorYearSpend)} prior-year spend</p>
        </KpiTile>
      </div>

      <div className="bg-card border border-line rounded-md p-4">
        <h3 className="section-title mb-3">Return cohorts by first-visit month</h3>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-ink-muted uppercase">
              <th className="text-left py-1.5">Cohort</th>
              <th className="text-right py-1.5">New patients</th>
              <th className="text-right py-1.5">30d</th>
              <th className="text-right py-1.5">60d</th>
              <th className="text-right py-1.5">90d</th>
              <th className="text-right py-1.5">180d</th>
            </tr>
          </thead>
          <tbody>
            {tenant.retentionCohorts.map((r) => (
              <tr key={r.cohortMonth}>
                <td className="py-1.5 tabular-nums">
                  {new Date(r.cohortMonth + "T00:00").toLocaleDateString("en-US", { month: "short", year: "numeric" })}
                </td>
                <td className="py-1.5 tabular-nums text-right">{r.cohortSize}</td>
                <td className="py-1.5 tabular-nums text-right">{windowCell(r.returned30, r.cohortSize)}</td>
                <td className="py-1.5 tabular-nums text-right">{windowCell(r.returned60, r.cohortSize)}</td>
                <td className="py-1.5 tabular-nums text-right">{windowCell(r.returned90, r.cohortSize)}</td>
                <td className="py-1.5 tabular-nums text-right">{windowCell(r.returned180, r.cohortSize)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function windowCell(returned: number | null, cohortSize: number): string {
  if (returned === null || cohortSize === 0) return "—";
  return `${Math.round((returned / cohortSize) * 100)}%`;
}
