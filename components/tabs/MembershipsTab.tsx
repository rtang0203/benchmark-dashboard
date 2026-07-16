"use client";

import type { TenantData } from "@/lib/types";
import KpiTile from "@/components/ui/KpiTile";
import { formatCurrency, formatNumber } from "@/lib/format";

export default function MembershipsTab({ tenant }: { tenant: TenantData }) {
  if (tenant.membershipPlans.length === 0) {
    return <p className="text-sm text-ink-faint">No data yet.</p>;
  }

  const membershipRevenue = tenant.services
    .filter((s) => s.category === "membership")
    .reduce((sum, s) => sum + s.revenue, 0);

  const newThisMonth = tenant.membershipPlans.reduce(
    (s, p) => s + p.newThisMonth,
    0,
  );

  return (
    <div>
      <div className="grid grid-cols-3 gap-4 mb-4">
        <KpiTile
          label="Active members"
          value={String(tenant.memberships.activeMembers)}
        />
        <KpiTile
          label="Membership billing this month"
          value={formatCurrency(membershipRevenue)}
          tone="money"
        />
        <KpiTile
          label="New members this month"
          value={String(newThisMonth)}
        />
      </div>

      <div className="bg-card border border-line rounded-md p-4">
        <h3 className="section-title mb-3">Membership plans</h3>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-ink-muted uppercase">
              <th className="text-left py-1.5 font-medium">Plan</th>
              <th className="text-right py-1.5 font-medium">Active</th>
              <th className="text-right py-1.5 font-medium">
                Paused / past due
              </th>
              <th className="text-right py-1.5 font-medium">Cancelled</th>
              <th className="text-right py-1.5 font-medium">
                New this month
              </th>
            </tr>
          </thead>
          <tbody>
            {tenant.membershipPlans.map((plan) => (
              <tr key={plan.planName} className="border-t border-line">
                <td className="py-1.5">{plan.planName}</td>
                <td className="py-1.5 text-right tabular-nums">
                  {formatNumber(plan.active)}
                </td>
                <td className="py-1.5 text-right tabular-nums">
                  {formatNumber(plan.paused)}
                </td>
                <td className="py-1.5 text-right tabular-nums">
                  {formatNumber(plan.cancelled)}
                </td>
                <td className="py-1.5 text-right tabular-nums">
                  {formatNumber(plan.newThisMonth)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
