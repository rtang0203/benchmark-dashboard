"use client";

import type { TenantData, Tier } from "@/lib/types";
import { canAccessFeature } from "@/lib/tiers";
import { formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import KpiTile from "@/components/ui/KpiTile";
import LockedVeil from "@/components/ui/LockedVeil";
import { createMoneyFinderAttribution } from "@/app/dashboard/actions";

export default function HomeTab({ tenant, tier }: { tenant: TenantData; tier: Tier }) {
  const missed = tenant.appointments.noShow + tenant.appointments.cancelled;
  const noShowRate = tenant.appointments.totalBooked ? (missed / tenant.appointments.totalBooked) * 100 : 0;
  const rebookRate = tenant.appointments.completed ? (tenant.appointments.rebooked / tenant.appointments.completed) * 100 : 0;
  const summary = tenant.lockedSummaries.money_finder_full;
  const moneyUnlocked = canAccessFeature(tier, "money_finder_full");

  const moneyCard = (
    <div className="bg-card border border-line rounded-md p-4 border-l-4 border-l-[#1F7A4D]">
      <div className="text-[10px] font-bold uppercase tracking-wide text-ink-muted">Money Finder</div>
      <div className="mt-2 text-[22px] font-bold text-pos tabular-nums">{formatCurrency(summary?.amount ?? missed * tenant.appointments.avgTicket)}</div>
      <p className="text-xs text-ink-muted">No-show and cancellation leakage based on current month activity.</p>
      {moneyUnlocked && (
        <form action={createMoneyFinderAttribution} className="mt-3">
          <input type="hidden" name="tenantId" value={tenant.tenantId} />
          <button className="rounded bg-[#1C4E80] px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-white">Fix It</button>
        </form>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <section>
        <h2 className="section-title mb-3">Three Numbers</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <KpiTile label="MTD revenue" value={formatCurrency(tenant.kpis.mtdRevenue)} tone="money" />
          <KpiTile label="No-show / cancel rate" value={formatPercent(noShowRate)} tone={noShowRate > 10 ? "crit" : undefined}>
            <div className="mt-1 text-[11px] text-ink-faint">{formatNumber(missed)} visits missed</div>
          </KpiTile>
          <KpiTile label="Rebooking rate" value={formatPercent(rebookRate)} />
        </div>
      </section>

      <section>
        <h2 className="section-title mb-3">Money Finder</h2>
        {moneyUnlocked ? moneyCard : (
          <LockedVeil requiredTier={summary?.requiredTier ?? "clarity"} amount={summary?.amount ?? 0} label={summary?.label ?? "Potential monthly leakage"}>
            {moneyCard}
          </LockedVeil>
        )}
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-md border-l-4 border-l-[#B7791F] bg-[#FBF1DC] p-4 text-sm text-ink">Schedule source alerts are pending live PMS data.</div>
        <div className="rounded-md border-l-4 border-l-[#B03A2E] bg-[#F7E6E3] p-4 text-sm text-ink">Review service mappings when imports add new raw service names.</div>
      </section>
    </div>
  );
}
