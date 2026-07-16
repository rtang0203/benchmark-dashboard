"use client";

import { useMemo } from "react";
import {
  ResponsiveContainer,
  LineChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Line,
  Legend,
} from "recharts";
import type { RevenueQuality } from "@/lib/types";
import { chartPalette } from "@/lib/theme";
import { serviceCategoryLabel } from "@/lib/serviceCategories";

const LINE_COLORS = [
  "#16365C",
  "#1C4E80",
  "#B7791F",
  "#1F7A4D",
  "#B03A2E",
  "#C9A227",
];

type TrendRow = RevenueQuality["trend"][number];

export default function CategoryTrendChart({
  trend,
}: {
  trend: TrendRow[];
}) {
  const { data, keys } = useMemo(() => {
    if (trend.length === 0) return { data: [], keys: [] };

    // Sum revenue per category across all periods to rank them
    const totals = new Map<string, number>();
    for (const r of trend) {
      totals.set(r.category, (totals.get(r.category) ?? 0) + r.revenue);
    }

    // Top 5 categories by total revenue
    const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    const top5 = new Set(sorted.slice(0, 5).map(([cat]) => cat));
    const hasOther = sorted.length > 5;

    // Pivot: one object per period, keyed by category
    const byPeriod = new Map<string, Record<string, number>>();
    for (const r of trend) {
      let row = byPeriod.get(r.period);
      if (!row) {
        row = {};
        byPeriod.set(r.period, row);
      }
      if (top5.has(r.category)) {
        row[r.category] = (row[r.category] ?? 0) + r.revenue;
      } else {
        row["Other"] = (row["Other"] ?? 0) + r.revenue;
      }
    }

    // Sort periods chronologically
    const periods = [...byPeriod.keys()].sort();
    const pivoted = periods.map((p) => ({
      period: new Date(p + "T00:00").toLocaleDateString("en-US", {
        month: "short",
      }),
      ...byPeriod.get(p),
    }));

    // Build ordered key list (top5 in rank order, then Other)
    const orderedKeys = sorted.slice(0, 5).map(([cat]) => cat);
    if (hasOther) orderedKeys.push("Other");

    return { data: pivoted, keys: orderedKeys };
  }, [trend]);

  if (trend.length === 0) {
    return <p className="text-sm text-ink-faint">No data yet.</p>;
  }

  const c = chartPalette;

  return (
    <ResponsiveContainer width="100%" height={280}>
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid stroke={c.grid} vertical={false} />
        <XAxis
          dataKey="period"
          tick={{ fill: c.axis, fontSize: 11 }}
          axisLine={{ stroke: c.grid }}
          tickLine={false}
        />
        <YAxis
          tick={{ fill: c.axis, fontSize: 11 }}
          axisLine={{ stroke: c.grid }}
          tickLine={false}
          tickFormatter={(v: number) => `$${Math.round(v / 1000)}k`}
        />
        <Tooltip />
        <Legend
          formatter={(value: string) => serviceCategoryLabel(value)}
        />
        {keys.map((key, i) => (
          <Line
            key={key}
            type="monotone"
            dataKey={key}
            stroke={LINE_COLORS[i]}
            strokeWidth={2}
            dot={false}
            name={key}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
