"use client";

import type { TenantData } from "@/lib/types";
import { formatDateRange } from "@/lib/format";
import OverviewTab from "@/components/tabs/OverviewTab";
import NewPatientsTab from "@/components/tabs/NewPatientsTab";
import EquipmentTab from "@/components/tabs/EquipmentTab";
import StaffTab from "@/components/tabs/StaffTab";
import RevenueQualityTab from "@/components/tabs/RevenueQualityTab";
import RetentionTab from "@/components/tabs/RetentionTab";
import ScheduleTab from "@/components/tabs/ScheduleTab";
import MembershipsTab from "@/components/tabs/MembershipsTab";
import LockedVeil from "@/components/ui/LockedVeil";

function FakeTable({ title }: { title: string }) {
  return (
    <div className="bg-card p-4">
      <h3 className="text-xs font-bold uppercase tracking-wide text-ink-muted mb-3">{title}</h3>
      <div className="space-y-2">
        {[1, 2, 3].map((i) => <div key={i} className="h-8 rounded bg-row-hover" />)}
      </div>
    </div>
  );
}

export default function PerformanceTab({ tenant, showStaff }: { tenant: TenantData; showStaff: boolean }) {
  const equipmentSummary = tenant.lockedSummaries.equipment_pl;
  const staffSummary = tenant.lockedSummaries.staff_comp;
  const revenueQualityPeriod = tenant.revenueQuality?.period ?? `${tenant.kpis.dataCurrentThrough.slice(0, 8)}01`;

  return (
    <div className="space-y-8">
      <section>
        <h2 className="section-title mb-3">Overview</h2>
        <OverviewTab tenant={tenant} />
      </section>
      <section>
        <div className="mb-3">
          <h2 className="section-title">Revenue Quality</h2>
          <p className="mt-1 text-xs text-ink-faint">
            Month to date · {formatDateRange(revenueQualityPeriod, tenant.kpis.dataCurrentThrough)}
          </p>
        </div>
        <RevenueQualityTab tenant={tenant} />
      </section>
      <section>
        <h2 className="section-title mb-3">New Patients</h2>
        <NewPatientsTab tenant={tenant} />
      </section>
      <section>
        <h2 className="section-title mb-3">Retention</h2>
        <RetentionTab tenant={tenant} />
      </section>
      <section>
        <h2 className="section-title mb-3">Schedule Health</h2>
        <ScheduleTab tenant={tenant} />
      </section>
      <section>
        <h2 className="section-title mb-3">Memberships</h2>
        <MembershipsTab tenant={tenant} />
      </section>
      <section>
        {tenant.equipment ? <EquipmentTab tenant={{ ...tenant, equipment: tenant.equipment }} /> : (
          <LockedVeil requiredTier={equipmentSummary?.requiredTier ?? "clarity"} amount={equipmentSummary?.amount ?? 0} label={equipmentSummary?.label ?? "Equipment drag found"}>
            <FakeTable title="Equipment P&L" />
          </LockedVeil>
        )}
      </section>
      {showStaff && (
        <section>
          {tenant.staff ? <StaffTab tenant={{ ...tenant, staff: tenant.staff }} /> : (
            <LockedVeil requiredTier={staffSummary?.requiredTier ?? "clarity"} amount={staffSummary?.amount ?? 0} label={staffSummary?.label ?? "Comp opportunity"}>
              <FakeTable title="Staff & Comp" />
            </LockedVeil>
          )}
        </section>
      )}
    </div>
  );
}
