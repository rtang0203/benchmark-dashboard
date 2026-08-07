"use client";

import type { Recommendation, TenantData } from "@/lib/types";
import { formatCurrency } from "@/lib/format";
import { canAccessFeature } from "@/lib/tiers";
import Card from "@/components/ui/Card";
import Tag from "@/components/ui/Tag";
import LockedVeil from "@/components/ui/LockedVeil";
import { acceptRecommendation, dismissRecommendation, snoozeRecommendation } from "@/components/tabs/recommendationActions";
import { createMoneyFinderAttribution } from "@/app/dashboard/actions";

function impact(rec: Recommendation) {
  return rec.impactPerMonth ?? 0;
}

function Evidence({ evidence }: { evidence: unknown }) {
  if (!evidence || typeof evidence !== "object") return null;
  if (Array.isArray(evidence)) {
    return (
      <dl className="mt-2 grid gap-2 text-xs text-ink-muted sm:grid-cols-2">
        {evidence.map((item, index) => {
          if (typeof item !== "object" || item === null || Array.isArray(item)) return null;
          const entry = item as Record<string, unknown>;
          return (
            <div key={index} className="rounded border border-line p-2">
              <dt className="font-bold text-ink">{String(entry.label ?? "")}</dt>
              <dd className="mt-1">{String(entry.value ?? "")}</dd>
              <dd className="text-ink-faint">{String(entry.period ?? "")}</dd>
            </div>
          );
        })}
      </dl>
    );
  }
  return (
    <dl className="mt-2 grid gap-1 text-xs text-ink-muted sm:grid-cols-2">
      {Object.entries(evidence as Record<string, unknown>).map(([key, value]) => (
        <div key={key} className="flex gap-2"><dt className="font-bold text-ink">{key}</dt><dd>{String(value)}</dd></div>
      ))}
    </dl>
  );
}

function Actions({ id }: { id: string }) {
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <form action={acceptRecommendation}><input type="hidden" name="id" value={id} /><button className="rounded bg-[#1C4E80] px-3 py-1.5 text-[11px] font-bold uppercase text-white">Accept</button></form>
      <form action={snoozeRecommendation}><input type="hidden" name="id" value={id} /><button className="rounded border border-line px-3 py-1.5 text-[11px] font-bold uppercase text-ink">Snooze 2 weeks</button></form>
      <form action={dismissRecommendation}><input type="hidden" name="id" value={id} /><button className="rounded border border-line px-3 py-1.5 text-[11px] font-bold uppercase text-ink-muted">Dismiss</button></form>
    </div>
  );
}

export default function RecommendationsTab({ tenant }: { tenant: TenantData }) {
  const moneySummary = tenant.lockedSummaries.money_finder_full;
  const moneyUnlocked = canAccessFeature(tenant.tier, "money_finder_full");
  const missedVisits = tenant.appointments.noShow + tenant.appointments.cancelled;
  const moneyCard = (
    <div className="bg-card border border-line rounded-md p-4 border-l-4 border-l-[#1F7A4D]">
      <div className="text-[10px] font-bold uppercase tracking-wide text-ink-muted">Money Finder</div>
      <div className="mt-2 text-[22px] font-bold text-pos tabular-nums">
        {formatCurrency(moneySummary?.amount ?? missedVisits * tenant.appointments.avgTicket)}
      </div>
      <p className="text-xs text-ink-muted">No-show and cancellation leakage based on current month activity.</p>
      {moneyUnlocked && (
        <form action={createMoneyFinderAttribution} className="mt-3">
          <input type="hidden" name="tenantId" value={tenant.tenantId} />
          <button className="rounded bg-[#1C4E80] px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-white">Fix It</button>
        </form>
      )}
    </div>
  );

  const recommendationSummary = tenant.lockedSummaries.recommendations;
  const sorted = tenant.recommendations ? [...tenant.recommendations].sort((a, b) => impact(b) - impact(a)) : [];
  const hero = sorted.find((rec) => rec.status === "new");
  const board = sorted.filter((rec) => ["new", "accepted", "in_progress", "done"].includes(rec.status));
  const measured = sorted.filter((rec) => rec.status === "measured");

  const recommendationContent = !tenant.recommendations ? (
    <LockedVeil
      requiredTier={recommendationSummary?.requiredTier ?? "clarity"}
      amount={recommendationSummary?.amount ?? null}
      label={recommendationSummary?.label ?? "Open recommendation value"}
    >
      <Card><div className="h-40 rounded bg-row-hover" /></Card>
    </LockedVeil>
  ) : sorted.length === 0 ? (
    <Card><p className="text-sm text-ink-muted">Your recommendations are being prepared.</p></Card>
  ) : (
    <>
      {hero && (
        <Card className="border-l-4 border-l-[#1F7A4D]">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wide text-ink-muted">Top recommendation</div>
              <h2 className="mt-1 text-lg font-bold text-[#16365C]">{hero.title}</h2>
              <p className="mt-1 text-sm text-ink-muted">{hero.detail}</p>
            </div>
            {hero.impactPerMonth !== null ? (
              <div className="text-[22px] font-bold text-pos tabular-nums">
                {formatCurrency(hero.impactPerMonth)}/mo
              </div>
            ) : null}
          </div>
          <Evidence evidence={hero.evidence} />
          <Actions id={hero.id} />
        </Card>
      )}

      <section>
        <h2 className="section-title mb-3">Ranked Recommendations</h2>
        <div className="space-y-3">
          {sorted.map((rec) => (
            <Card key={rec.id}>
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-4">
                <div><h3 className="text-sm font-bold text-ink">{rec.title}</h3><p className="mt-1 text-sm text-ink-muted">{rec.detail}</p></div>
                <div className="flex items-center gap-2">
                  {rec.impactPerMonth !== null ? (
                    <span className="text-sm tabular-nums text-pos whitespace-nowrap">
                      ~{formatCurrency(rec.impactPerMonth)}/mo
                    </span>
                  ) : null}
                  <Tag>{rec.effort}</Tag>
                </div>
              </div>
              <Evidence evidence={rec.evidence} />
            </Card>
          ))}
        </div>
      </section>

      <section className="bg-card border border-line rounded-md overflow-x-auto">
        <h2 className="section-title m-4 mb-3">Open Recommendations</h2>
        <table className="w-full min-w-[620px] text-sm">
          <thead><tr><th className="px-3 py-2 text-left">Recommendation</th><th className="px-3 py-2 text-right">Est. impact</th><th className="px-3 py-2 text-left">Effort</th><th className="px-3 py-2 text-left">Status</th></tr></thead>
          <tbody>
            {board.map((rec) => <tr key={rec.id} className="border-b border-line"><td className="px-3 py-2 text-ink">{rec.title}</td><td className="px-3 py-2 text-right tabular-nums">{rec.impactPerMonth === null ? null : formatCurrency(rec.impactPerMonth)}</td><td className="px-3 py-2"><Tag>{rec.effort}</Tag></td><td className="px-3 py-2 text-ink-muted">{rec.status}</td></tr>)}
          </tbody>
        </table>
      </section>

      {measured.length > 0 && (
        <section><h2 className="section-title mb-3">Measured Results</h2><div className="space-y-3">{measured.map((rec) => <Card key={rec.id}><h3 className="font-bold text-ink">{rec.title}</h3><p className="text-sm text-ink-muted">{rec.detail}</p></Card>)}</div></section>
      )}
    </>
  );

  return (
    <div className="space-y-6">
      <section>
        <h2 className="section-title mb-3">Money Finder</h2>
        {moneyUnlocked ? moneyCard : (
          <LockedVeil
            requiredTier={moneySummary?.requiredTier ?? "clarity"}
            amount={moneySummary?.amount ?? 0}
            label={moneySummary?.label ?? "Potential monthly leakage"}
          >
            {moneyCard}
          </LockedVeil>
        )}
      </section>
      {recommendationContent}
    </div>
  );
}
