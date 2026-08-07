"use client";

import type { TenantData } from "@/lib/types";
import { chartPalette } from "@/lib/theme";
import { formatNumber, formatCurrency, formatPercent } from "@/lib/format";
import KpiTile from "@/components/ui/KpiTile";
import NewPatientsBarChart from "@/components/charts/NewPatientsBarChart";
import PatientMixDonut from "@/components/charts/PatientMixDonut";

export default function NewPatientsTab({ tenant }: { tenant: TenantData }) {
  const { newPatients, newPatientsByWeek, retention } = tenant;
  const c = chartPalette;
  const { newRevenue, returningRevenue } = newPatients;
  const totalRev = newRevenue + returningRevenue;
  const retPct = retention.cohortSize ? (retention.returned / retention.cohortSize) * 100 : 0;

  return (
    <div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="col-span-1 md:col-span-2 bg-card border border-line rounded-md p-4">
          <h2 className="section-title mb-3">New patients, last 12 completed weeks</h2>
          <NewPatientsBarChart data={newPatientsByWeek} />
        </div>
        <div className="flex flex-col gap-4">
          <KpiTile label="New Patients This Month" value={formatNumber(newPatients.thisMonth)} />
          <div className="bg-card border border-line rounded-md p-4 flex-1">
            <h2 className="section-title mb-3">New vs returning, this month</h2>
            <PatientMixDonut newPatients={newPatients.newPatients} returningPatients={newPatients.returningPatients} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
        <div className="col-span-1 md:col-span-2 bg-card border border-line rounded-md p-4">
          <h2 className="section-title mb-3">New vs returning revenue, this month</h2>
          <div className="flex h-3 rounded-sm overflow-hidden bg-row-hover">
            <span style={{ flexGrow: newRevenue || 0, backgroundColor: c.mixNew }} />
            <span style={{ flexGrow: returningRevenue || 0, backgroundColor: c.mixReturning }} />
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: c.mixNew }} />
              <span className="text-ink">New {formatCurrency(newRevenue)}</span>
              <span className="text-ink-faint">({totalRev ? Math.round((newRevenue / totalRev) * 100) : 0}%)</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: c.mixReturning }} />
              <span className="text-ink">Returning {formatCurrency(returningRevenue)}</span>
              <span className="text-ink-faint">({totalRev ? Math.round((returningRevenue / totalRev) * 100) : 0}%)</span>
            </span>
          </div>
        </div>
        <KpiTile label="90-Day Retention" value={formatPercent(retPct)}>
          <div className="mt-1 text-[11px] text-ink-faint">{formatNumber(retention.returned)} of {formatNumber(retention.cohortSize)} new patients returned</div>
        </KpiTile>
      </div>
    </div>
  );
}
