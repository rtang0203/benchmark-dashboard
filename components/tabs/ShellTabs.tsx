"use client";

import type { TenantData, Tier } from "@/lib/types";
import { canAccessFeature } from "@/lib/tiers";
import LockedVeil from "@/components/ui/LockedVeil";

function Placeholder({ title, copy }: { title: string; copy: string }) {
  return (
    <div className="bg-card border border-line rounded-md p-4">
      <h2 className="section-title mb-3">{title}</h2>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="h-24 rounded bg-row-hover" />
        <div className="h-24 rounded bg-row-hover" />
        <div className="h-24 rounded bg-row-hover" />
      </div>
      <p className="mt-3 text-sm text-ink-muted">{copy}</p>
    </div>
  );
}

export function BenchmarkTab({ tier }: { tier: Tier }) {
  if (canAccessFeature(tier, "percentiles")) {
    return <Placeholder title="Benchmark" copy="Benchmark cohort cards will appear when enough verified data is available." />;
  }
  return (
    <LockedVeil requiredTier="clarity" amount={0} label="Benchmark cohort view">
      <Placeholder title="Benchmark" copy="Benchmark cohort cards will appear when enough verified data is available." />
    </LockedVeil>
  );
}

export function MarketIntelTab({ tier }: { tier: Tier }) {
  if (canAccessFeature(tier, "market_intel_full")) {
    return <Placeholder title="Market Intel" copy="Connecting your market." />;
  }
  return (
    <LockedVeil requiredTier="clarity" amount={0} label="Market intel full">
      <Placeholder title="Market Intel" copy="Competitor monitoring will appear here." />
    </LockedVeil>
  );
}

export function MoneyTab({ tier }: { tier: Tier }) {
  if (canAccessFeature(tier, "valuation")) {
    return <Placeholder title="Money" copy="Margin and valuation workstreams coming soon." />;
  }
  return (
    <LockedVeil requiredTier="growth" amount={0} label="Money system">
      <Placeholder title="Money" copy="Margin and valuation workstreams are Growth features." />
    </LockedVeil>
  );
}

export function VerificationTab({ tier }: { tier: Tier }) {
  if (canAccessFeature(tier, "percentiles")) {
    return <Placeholder title="Verification" copy="Data verification and diligence shells are ready for imported data." />;
  }
  return (
    <LockedVeil requiredTier="clarity" amount={0} label="Verification">
      <Placeholder title="Verification" copy="Data verification and diligence shells are ready for imported data." />
    </LockedVeil>
  );
}

export function GoalsLockedShell({ tenant }: { tenant: TenantData }) {
  if (canAccessFeature(tenant.tier, "goal_tracker")) {
    return <Placeholder title="Goal Tracker" copy="Goal milestones coming soon." />;
  }
  const summary = tenant.lockedSummaries.recommendations;
  return (
    <LockedVeil requiredTier="clarity" amount={summary?.amount ?? 0} label="Goal tracker">
      <Placeholder title="Goal Tracker" copy="Goal milestones unlock at Clarity." />
    </LockedVeil>
  );
}
