import type { ReactNode } from "react";

interface KpiTileProps {
  label: string;
  value: string;
  tone?: "money" | "crit";
  children?: ReactNode;
}

export default function KpiTile({ label, value, tone, children }: KpiTileProps) {
  const valueClass = tone === "money" ? "text-pos" : tone === "crit" ? "text-neg" : "text-[#16365C]";
  return (
    <div className="bg-card border border-line rounded-md p-4">
      <div className="text-[10px] uppercase tracking-[0.14em] text-ink-muted font-bold">{label}</div>
      <div className={`mt-2 text-[24px] leading-tight font-bold tabular-nums ${valueClass}`}>{value}</div>
      {children}
    </div>
  );
}
