"use client";

import type { TenantData } from "@/lib/types";
import { formatCurrency, formatNumber, formatPercent, formatDate, formatDateRange } from "@/lib/format";
import KpiTile from "@/components/ui/KpiTile";
import Delta from "@/components/ui/Delta";
import RevenueLineChart from "@/components/charts/RevenueLineChart";
import ServiceMixBars from "@/components/charts/ServiceMixBars";

function daysBefore(iso: string, days: number) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export default function OverviewTab({ tenant }: { tenant: TenantData }) {
  const { kpis, revenueByWeek, services, appointments, memberships } = tenant;
  const missed = appointments.noShow + appointments.cancelled;
  const noShowRate = appointments.totalBooked ? (missed / appointments.totalBooked) * 100 : 0;
  const lostRevenue = missed * appointments.avgTicket;
  const rebookRate = appointments.completed ? (appointments.rebooked / appointments.completed) * 100 : 0;
  const last7DaysStart = daysBefore(kpis.dataCurrentThrough, 6);
  const monthStart = `${kpis.dataCurrentThrough.slice(0, 8)}01`;
  const activePatientsStart = daysBefore(kpis.dataCurrentThrough, 89);

  return (
    <div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <KpiTile label="Last 7 Days Revenue" value={formatCurrency(kpis.weekRevenue)} tone="money">
          <div className="mt-1 text-[11px] text-ink-faint">{formatDateRange(last7DaysStart, kpis.dataCurrentThrough)}</div>
          <Delta value={kpis.weekRevenueDeltaPct} />
        </KpiTile>
        <KpiTile label="Month-to-Date Revenue" value={formatCurrency(kpis.mtdRevenue)}>
          <div className="mt-1 text-[11px] text-ink-faint">{formatDateRange(monthStart, kpis.dataCurrentThrough)}</div>
        </KpiTile>
        <KpiTile label="Active Patients, Last 90 Days" value={formatNumber(kpis.activePatients)}>
          <div className="mt-1 text-[11px] text-ink-faint">{formatDateRange(activePatientsStart, kpis.dataCurrentThrough)}</div>
        </KpiTile>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
        <KpiTile label="No-show / Cancellation Rate" value={formatPercent(noShowRate)} tone={noShowRate > 10 ? "crit" : undefined}>
          <div className="mt-1 text-[11px] text-ink-faint">Est. {formatCurrency(lostRevenue)}/mo lost</div>
        </KpiTile>
        <KpiTile label="Rebooking Rate" value={formatPercent(rebookRate)}>
          <div className="mt-1 text-[11px] text-ink-faint">{formatNumber(appointments.rebooked)} of {formatNumber(appointments.completed)} completed</div>
        </KpiTile>
        <KpiTile label="Membership MRR" value={formatCurrency(memberships.mrr)} tone="money">
          <div className="mt-1 text-[11px] text-ink-faint">{formatNumber(memberships.activeMembers)} active members</div>
        </KpiTile>
      </div>

      <div className="mt-6 bg-card border border-line rounded-md p-4">
        <h2 className="section-title mb-3">Revenue by service category, month to date</h2>
        <ServiceMixBars services={services} />
      </div>

      <div className="mt-6 bg-card border border-line rounded-md p-4">
        <h2 className="section-title mb-3">Weekly revenue, last 12 completed weeks</h2>
        <RevenueLineChart data={revenueByWeek} />
      </div>

      <p className="mt-3 text-xs text-ink-faint">Data current through {formatDate(kpis.dataCurrentThrough)}</p>
    </div>
  );
}
