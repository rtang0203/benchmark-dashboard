import type { ReactNode } from "react";
import type { Tier } from "@/lib/tiers";
import { tierPrices } from "@/lib/tiers";
import { formatCurrency } from "@/lib/format";

export default function LockedVeil({
  requiredTier,
  amount,
  label,
  children,
  unlocked = false,
}: {
  requiredTier: Tier;
  amount: number | null;
  label: string;
  children: ReactNode;
  unlocked?: boolean;
}) {
  if (unlocked) return <>{children}</>;
  return (
    <div className="relative overflow-hidden rounded-md border border-line bg-card">
      <div className="pointer-events-none select-none blur-[2px] opacity-45">{children}</div>
      <div className="absolute inset-0 flex items-center justify-center bg-[rgba(244,247,251,.82)] backdrop-blur-[2px] p-4">
        <div className="text-center">
          <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-ink-muted">{label}</div>
          {amount !== null ? (
            <div className="mt-1 text-[28px] font-bold tabular-nums text-pos">
              {formatCurrency(amount)}
            </div>
          ) : null}
          <div className="mt-1 text-[11px] font-semibold text-ink-muted">Unlocks at {tierPrices[requiredTier]}</div>
        </div>
      </div>
    </div>
  );
}
