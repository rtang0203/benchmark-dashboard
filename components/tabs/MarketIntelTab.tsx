"use client";

import { useState } from "react";
import type { AppUser, MarketComparisonScope, MarketOffering, TenantData } from "@/lib/types";
import { canAccessFeature } from "@/lib/tiers";
import LockedVeil from "@/components/ui/LockedVeil";

function money(minor: number | null, currency: string | null) {
  if (minor === null) return "Public price unavailable";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency ?? "USD" }).format(minor / 100);
}

export default function MarketIntelTab({ tenant, profile }: { tenant: TenantData; profile: AppUser }) {
  const { marketIntel } = tenant;
  const allCompetitors = marketIntel.competitors;
  const metroCompetitors = marketIntel.tenantMetro
    ? allCompetitors.filter((competitor) => competitor.metroKeys.includes(marketIntel.tenantMetro!.key))
    : [];
  const metroAvailable = Boolean(marketIntel.tenantMetro && metroCompetitors.length);
  const [scope, setScope] = useState<MarketComparisonScope>(() => metroAvailable ? "metro" : "all");
  const selectedCompetitors = scope === "metro" && metroAvailable ? metroCompetitors : allCompetitors;
  const selectedCompetitorIds = new Set(selectedCompetitors.map((competitor) => competitor.id));
  const competitors = new Map(selectedCompetitors.map((competitor) => [competitor.id, competitor]));
  const selectedOfferings = marketIntel.offerings.filter((offering) => selectedCompetitorIds.has(offering.competitorId));
  const selectedChanges = marketIntel.changes.filter((change) => change.competitorId !== null && selectedCompetitorIds.has(change.competitorId));
  const currentOffers = selectedOfferings.filter((offering) => offering.offeringType === "offer" && (!offering.validThrough || offering.validThrough >= new Date().toISOString().slice(0, 10)));
  const pricedRows = selectedOfferings.filter((offering) => offering.offeringType === "service");
  const membershipsAndPackages = selectedOfferings.filter((offering) => offering.offeringType === "membership" || offering.offeringType === "package");
  const freshGroups = new Map<string, MarketOffering[]>();
  for (const offering of pricedRows.filter((item) => item.isFresh && item.serviceCatalogId && item.amountMinMinor !== null)) {
    const key = `${offering.serviceCatalogId}:${offering.priceUnit}:${offering.qualifier?.normalize("NFKC").toLowerCase() ?? "base"}`;
    freshGroups.set(key, [...(freshGroups.get(key) ?? []), offering]);
  }
  const completedCrawls = selectedCompetitors.filter((competitor) => (competitor.crawlStatus === "complete" || competitor.crawlStatus === "partial") && competitor.crawledAt);
  const pricedCompetitorIds = new Set(selectedOfferings.filter((offering) => offering.isFresh).map((offering) => offering.competitorId));
  const staleCompetitorIds = new Set(selectedOfferings.filter((offering) => !offering.isFresh).map((offering) => offering.competitorId));
  const latestSuccessfulCrawlAt = completedCrawls.map((competitor) => competitor.crawledAt!).sort().at(-1) ?? null;
  const allSections = profile.role === "admin" || canAccessFeature(tenant.tier, "market_intel_full");

  if (!allCompetitors.length) {
    return <section className="rounded-md border border-line bg-card p-6"><h2 className="section-title">Market Intel</h2><p className="mt-2 text-sm text-ink-muted">No competitors in the database yet.</p></section>;
  }

  return <div className="space-y-6">
    <section className="rounded-md border border-line bg-card p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="section-title">Market Intel</h2>
        <label className="text-sm text-ink-muted" htmlFor="market-comparison-scope">Comparison
          <select id="market-comparison-scope" className="ml-2 rounded border border-line bg-canvas px-2 py-1 text-ink" value={scope} onChange={(event) => setScope(event.target.value as MarketComparisonScope)}>
            <option value="metro" disabled={!metroAvailable}>Same metro: {marketIntel.tenantMetro?.name ?? "Unavailable"} ({metroCompetitors.length})</option>
            <option value="all">All competitors ({allCompetitors.length})</option>
          </select>
        </label>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-5">
        <div><p className="text-xs text-ink-muted">Competitors</p><p className="text-xl font-semibold">{selectedCompetitors.length}</p></div>
        <div><p className="text-xs text-ink-muted">Crawled</p><p className="text-xl font-semibold">{completedCrawls.length}</p></div>
        <div><p className="text-xs text-ink-muted">Priced</p><p className="text-xl font-semibold">{pricedCompetitorIds.size}</p></div>
        <div><p className="text-xs text-ink-muted">Stale</p><p className="text-xl font-semibold">{staleCompetitorIds.size}</p></div>
        <div><p className="text-xs text-ink-muted">Latest crawl</p><p className="text-sm font-medium">{latestSuccessfulCrawlAt ? new Date(latestSuccessfulCrawlAt).toLocaleDateString() : "Not completed"}</p></div>
      </div>
    </section>
    {!completedCrawls.length ? <section className="rounded-md border border-line bg-card p-4 text-sm text-ink-muted">A competitor crawl has not completed yet.</section> : null}
    {completedCrawls.length > 0 && !pricedCompetitorIds.size ? <section className="rounded-md border border-line bg-card p-4 text-sm text-ink-muted">Crawls completed, but no verified public prices are available yet.</section> : null}
    <section className="rounded-md border border-line bg-card p-4">
      <h2 className="section-title">Exact service prices</h2>
      {!pricedRows.length ? <p className="mt-2 text-sm text-ink-muted">No verified service prices.</p> : <>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[700px] text-sm">
            <thead className="border-b border-line text-left text-ink-muted"><tr><th className="pb-2">Service</th><th className="pb-2">Competitor</th><th className="pb-2">Price</th><th className="pb-2">Market range</th><th className="pb-2">Source</th></tr></thead>
            <tbody>{pricedRows.filter((offering) => offering.serviceCatalogId).map((offering) => {
              const key = `${offering.serviceCatalogId}:${offering.priceUnit}:${offering.qualifier?.normalize("NFKC").toLowerCase() ?? "base"}`;
              const amounts = (freshGroups.get(key) ?? []).flatMap((item) => item.amountMinMinor === null ? [] : [item.amountMinMinor]);
              const range = amounts.length ? `${money(Math.min(...amounts), offering.currency)} to ${money(Math.max(...amounts), offering.currency)}` : "Not comparable";
              return <tr key={offering.id} className="border-b border-line"><td className="py-3">{offering.displayName}{offering.qualifier ? <span className="block text-xs text-ink-muted">{offering.qualifier}</span> : null}</td><td>{competitors.get(offering.competitorId)?.name}</td><td>{offering.priceDisplay ?? money(offering.amountMinMinor, offering.currency)}{!offering.isFresh ? <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">Stale: last seen {new Date(offering.observedAt).toLocaleDateString()}</span> : null}</td><td>{range}</td><td><a href={offering.sourceUrl} target="_blank" rel="noreferrer" className="text-[#1C4E80] underline">Source</a><span className="ml-2 text-xs text-ink-muted">{new Date(offering.observedAt).toLocaleDateString()}</span></td></tr>;
            })}</tbody>
          </table>
        </div>
        {pricedRows.some((offering) => !offering.serviceCatalogId) ? <><h3 className="mt-5 font-semibold">Other published services</h3>{pricedRows.filter((offering) => !offering.serviceCatalogId).map((offering) => <p key={offering.id} className="mt-2 text-sm">{competitors.get(offering.competitorId)?.name}: {offering.displayName} · {offering.priceDisplay ?? money(offering.amountMinMinor, offering.currency)} · <a href={offering.sourceUrl} target="_blank" rel="noreferrer" className="text-[#1C4E80] underline">Source</a></p>)}</> : null}
      </>}
    </section>
    <section className="rounded-md border border-line bg-card p-4"><h2 className="section-title">Memberships and packages</h2>{membershipsAndPackages.length ? membershipsAndPackages.map((offering) => <p key={offering.id} className="mt-2 text-sm">{competitors.get(offering.competitorId)?.name}: {offering.displayName}{offering.qualifier ? ` (${offering.qualifier})` : ""} · {offering.priceDisplay ?? money(offering.amountMinMinor, offering.currency)} · <a href={offering.sourceUrl} target="_blank" rel="noreferrer" className="text-[#1C4E80] underline">Source</a></p>) : <p className="mt-2 text-sm text-ink-muted">No verified memberships or packages.</p>}</section>
    <section className="rounded-md border border-line bg-card p-4"><h2 className="section-title">Current offers</h2>{currentOffers.length ? currentOffers.map((offering) => <p key={offering.id} className="mt-2 text-sm">{competitors.get(offering.competitorId)?.name}: {offering.displayName} · {offering.priceDisplay ?? money(offering.amountMinMinor, offering.currency)}{offering.validThrough ? ` · valid through ${offering.validThrough}` : ""} · <a href={offering.sourceUrl} target="_blank" rel="noreferrer" className="text-[#1C4E80] underline">Source</a></p>) : <p className="mt-2 text-sm text-ink-muted">No current offers.</p>}</section>
    <LockedVeil requiredTier="clarity" amount={0} label="Market service gaps and change history" unlocked={allSections}>{allSections ? <>
      <section className="rounded-md border border-line bg-card p-4"><h2 className="section-title">Service gaps</h2>{marketIntel.serviceGapAvailable ? marketIntel.tenantServiceCatalogIds.filter((serviceId) => !selectedOfferings.some((offering) => offering.isFresh && offering.serviceCatalogId === serviceId)).map((serviceId) => <p key={serviceId} className="mt-2 text-sm">Mapped service {serviceId}: not offered by any selected competitor.</p>) : <p className="mt-2 text-sm text-ink-muted">Map your services before comparing service gaps.</p>}</section>
      <section className="rounded-md border border-line bg-card p-4"><h2 className="section-title">90-day market changes</h2>{selectedChanges.length ? selectedChanges.map((event) => <p key={event.id} className="mt-2 text-sm">{new Date(event.occurredAt).toLocaleDateString()}: {competitors.get(event.competitorId ?? "")?.name ?? "Competitor"} {event.eventType.replaceAll("_", " ")}</p>) : <p className="mt-2 text-sm text-ink-muted">No market changes in the last 90 days.</p>}</section>
    </> : <div className="rounded-md border border-line bg-card p-4 text-sm text-ink-muted">Market service gaps and 90-day market changes require Clarity.</div>}</LockedVeil>
  </div>;
}
