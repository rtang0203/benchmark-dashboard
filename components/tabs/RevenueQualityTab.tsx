"use client";

import type { TenantData } from "@/lib/types";
import KpiTile from "@/components/ui/KpiTile";
import { formatCurrency, formatPercent, formatNumber } from "@/lib/format";
import { serviceCategoryLabel } from "@/lib/serviceCategories";
import CategoryTrendChart from "@/components/charts/CategoryTrendChart";

export default function RevenueQualityTab({ tenant }: { tenant: TenantData }) {
  const rq = tenant.revenueQuality;
  if (!rq) return <p className="text-sm text-ink-faint">No data yet.</p>;

  const rate = rq.gross === 0 ? 0 : (rq.discounts / rq.gross) * 100;
  const sortedServices = [...tenant.services].sort((a, b) => b.revenue - a.revenue);

  return (
    <div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
        <KpiTile label="Gross sales" value={formatCurrency(rq.gross)} />
        <KpiTile label="Discounts" value={formatCurrency(rq.discounts)} />
        <KpiTile label="Net sales" value={formatCurrency(rq.net)} tone="money" />
        <KpiTile label="Discount rate" value={formatPercent(rate)} tone={rate > 15 ? "crit" : undefined} />
      </div>

      <div className="grid grid-cols-2 gap-4 mb-4">
        <KpiTile label="Operating net" value={formatCurrency(rq.operatingNet)} tone="money">
          <p className="text-xs text-ink-faint mt-1">treatments, retail, memberships</p>
        </KpiTile>
        <KpiTile label="Non-operating" value={formatCurrency(rq.nonOperatingNet)}>
          <p className="text-xs text-ink-faint mt-1">gift cards, credits, tips</p>
        </KpiTile>
      </div>

      <div className="bg-card border border-line rounded-md p-4 mb-4">
        <h3 className="text-xs font-bold uppercase tracking-wide text-ink-muted mb-3">Revenue by category, last 6 completed months</h3>
        <CategoryTrendChart trend={rq.trend} />
      </div>

      <div className="bg-card border border-line rounded-md p-4 mb-4">
        <h3 className="text-xs font-bold uppercase tracking-wide text-ink-muted mb-3">Discounts by category, month to date</h3>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-ink-muted uppercase">
              <th className="text-left py-1.5">Category</th>
              <th className="text-right py-1.5">Gross</th>
              <th className="text-right py-1.5">Discounts</th>
              <th className="text-right py-1.5">Discount %</th>
              <th className="text-right py-1.5">Net</th>
            </tr>
          </thead>
          <tbody>
            {sortedServices.map((s) => (
              <tr key={s.category}>
                <td className="py-1.5">{serviceCategoryLabel(s.category)}</td>
                <td className="py-1.5 tabular-nums text-right">{formatCurrency(s.gross)}</td>
                <td className="py-1.5 tabular-nums text-right">{formatCurrency(s.discount)}</td>
                <td className="py-1.5 tabular-nums text-right">{formatPercent(s.gross === 0 ? 0 : (s.discount / s.gross) * 100)}</td>
                <td className="py-1.5 tabular-nums text-right">{formatCurrency(s.revenue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bg-card border border-line rounded-md p-4 mb-4">
        <h3 className="text-xs font-bold uppercase tracking-wide text-ink-muted mb-3">Credited sales by staff, month to date</h3>
        {tenant.staffSales.length === 0 ? (
          <p className="text-sm text-ink-faint">No data yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-ink-muted uppercase">
                <th className="text-left py-1.5">Staff</th>
                <th className="text-right py-1.5">Net sales</th>
                <th className="text-right py-1.5">Discounts</th>
                <th className="text-right py-1.5">Transactions</th>
                <th className="text-right py-1.5">Patients</th>
              </tr>
            </thead>
            <tbody>
              {tenant.staffSales.map((s) => (
                <tr key={s.name}>
                  <td className="py-1.5">{s.name}</td>
                  <td className="py-1.5 tabular-nums text-right">{formatCurrency(s.revenue)}</td>
                  <td className="py-1.5 tabular-nums text-right">{formatCurrency(s.discount)}</td>
                  <td className="py-1.5 tabular-nums text-right">{formatNumber(s.transactions)}</td>
                  <td className="py-1.5 tabular-nums text-right">{formatNumber(s.patients)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="text-xs text-ink-faint mt-3">Checkout staff attribution from Boulevard sales. Excludes gift cards, account credits, and gratuity.</p>
      </div>
    </div>
  );
}
