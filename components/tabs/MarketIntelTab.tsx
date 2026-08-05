"use client";

import Link from "next/link";
import { useState } from "react";
import type { AppUser, MarketComparisonScope, MarketOffering, TenantData } from "@/lib/types";
import { normalizeMarketOfferingName } from "@/lib/marketIntel";
import { serviceCategoryLabel } from "@/lib/serviceCategories";
import { canAccessFeature } from "@/lib/tiers";
import LockedVeil from "@/components/ui/LockedVeil";

type CatalogMetadata = NonNullable<MarketOffering["serviceCatalog"]>;
type CompetitorNames = Map<string, string>;

function money(minor: number | null, currency: string | null) {
  if (minor === null) return "Public price unavailable";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency ?? "USD" }).format(minor / 100);
}

function offeringPrice(offering: MarketOffering): string {
  if (offering.priceDisplay) return offering.priceDisplay;
  if (offering.priceType === "range" && offering.amountMaxMinor !== null) {
    return `${money(offering.amountMinMinor, offering.currency)} to ${money(offering.amountMaxMinor, offering.currency)}`;
  }
  if (offering.priceType === "from") return `From ${money(offering.amountMinMinor, offering.currency)}`;
  return money(offering.amountMinMinor, offering.currency);
}

function exactDuplicateKey(offering: MarketOffering, identity: string): string {
  return JSON.stringify([
    offering.competitorId,
    identity,
    normalizeMarketOfferingName(offering.qualifier ?? ""),
    offering.priceType,
    offering.amountMinMinor,
    offering.amountMaxMinor,
    offering.currency,
    offering.priceUnit,
    offering.packageQuantity,
    offering.originalAmountMinor,
    offering.validFrom,
    offering.validThrough,
  ]);
}

function dedupeOfferings(rows: MarketOffering[], identity: (offering: MarketOffering) => string): MarketOffering[] {
  const newestByKey = new Map<string, MarketOffering>();
  for (const row of rows) {
    const key = exactDuplicateKey(row, identity(row));
    const current = newestByKey.get(key);
    if (!current || new Date(row.observedAt).getTime() > new Date(current.observedAt).getTime()) {
      newestByKey.set(key, row);
    }
  }
  return Array.from(newestByKey.values());
}

function displayCompetitor(names: CompetitorNames, competitorId: string): string {
  return names.get(competitorId) ?? "Unknown competitor";
}

function mappedServiceIdentity(offering: MarketOffering): string {
  return `catalog:${offering.serviceCatalog?.id ?? offering.serviceCatalogId ?? "missing"}`;
}

function authoredNameIdentity(offering: MarketOffering): string {
  return `name:${normalizeMarketOfferingName(offering.displayName)}`;
}

function groupMappedServices(rows: MarketOffering[], competitors: CompetitorNames) {
  const categories = new Map<string, { label: string; services: Map<string, { catalog: CatalogMetadata; rows: MarketOffering[] }> }>();
  for (const row of dedupeOfferings(rows, mappedServiceIdentity)) {
    const catalog = row.serviceCatalog;
    if (!catalog) continue;
    const category = categories.get(catalog.category) ?? {
      label: serviceCategoryLabel(catalog.category),
      services: new Map<string, { catalog: CatalogMetadata; rows: MarketOffering[] }>(),
    };
    const service = category.services.get(catalog.id) ?? { catalog, rows: [] };
    service.rows.push(row);
    category.services.set(catalog.id, service);
    categories.set(catalog.category, category);
  }
  return Array.from(categories.values())
    .map((category) => ({
      ...category,
      services: Array.from(category.services.values())
        .map((service) => ({
          ...service,
          rows: service.rows.sort((left, right) =>
            displayCompetitor(competitors, left.competitorId).localeCompare(displayCompetitor(competitors, right.competitorId))),
        }))
        .sort((left, right) => left.catalog.name.localeCompare(right.catalog.name)),
    }))
    .sort((left, right) => left.label.localeCompare(right.label));
}

function groupByAuthoredName(rows: MarketOffering[], competitors: CompetitorNames) {
  const groups = new Map<string, MarketOffering[]>();
  for (const row of dedupeOfferings(rows, authoredNameIdentity)) {
    const key = normalizeMarketOfferingName(row.displayName);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return Array.from(groups.values())
    .map((groupRows) => ({
      displayName: groupRows.map((row) => row.displayName).sort((left, right) => left.localeCompare(right))[0],
      rows: groupRows.sort((left, right) =>
        displayCompetitor(competitors, left.competitorId).localeCompare(displayCompetitor(competitors, right.competitorId))),
    }))
    .sort((left, right) => left.displayName.localeCompare(right.displayName));
}

function comparableMarketRange(offering: MarketOffering, mappedRows: MarketOffering[]): string {
  const catalogId = offering.serviceCatalog?.id;
  if (!catalogId || offering.amountMinMinor === null || !offering.currency || offering.priceType === "none") {
    return "Not enough comparable prices";
  }
  const qualifier = normalizeMarketOfferingName(offering.qualifier ?? "");
  const comparable = mappedRows.filter((row) =>
    row.serviceCatalog?.id === catalogId &&
    normalizeMarketOfferingName(row.qualifier ?? "") === qualifier &&
    row.currency === offering.currency &&
    row.priceUnit === offering.priceUnit &&
    row.packageQuantity === offering.packageQuantity &&
    row.priceType === offering.priceType &&
    row.amountMinMinor !== null &&
    (row.priceType !== "range" || row.amountMaxMinor !== null));
  if (new Set(comparable.map((row) => row.competitorId)).size < 2) {
    return "Not enough comparable prices";
  }
  const lower = Math.min(...comparable.map((row) => row.amountMinMinor as number));
  const upper = offering.priceType === "range"
    ? Math.max(...comparable.map((row) => row.amountMaxMinor as number))
    : Math.max(...comparable.map((row) => row.amountMinMinor as number));
  return `${money(lower, offering.currency)} to ${money(upper, offering.currency)}`;
}

function detailText(event: TenantData["marketIntel"]["changes"][number]): string {
  const displayName = typeof event.detail.display_name === "string" ? event.detail.display_name : null;
  const oldPrice = typeof event.detail.old_price === "string" ? event.detail.old_price : null;
  const newPrice = typeof event.detail.new_price === "string" ? event.detail.new_price : null;
  if (event.eventType === "competitor_price_changed" && displayName && oldPrice && newPrice) {
    return `${displayName}: ${oldPrice} to ${newPrice}`;
  }
  const humanized = event.eventType.replaceAll("_", " ");
  return displayName ? `${displayName}: ${humanized}` : humanized;
}

function sourceUrl(detail: Record<string, unknown>): string | null {
  return typeof detail.source_url === "string" && detail.source_url ? detail.source_url : null;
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
  const competitors = new Map(selectedCompetitors.map((competitor) => [competitor.id, competitor.name]));
  const selectedOfferings = marketIntel.offerings.filter((offering) => selectedCompetitorIds.has(offering.competitorId));
  const selectedChanges = marketIntel.changes.filter((change) => change.competitorId !== null && selectedCompetitorIds.has(change.competitorId));
  const today = new Date().toISOString().slice(0, 10);
  const mappedServices = dedupeOfferings(
    selectedOfferings.filter((offering) => offering.offeringType === "service" && offering.serviceCatalog !== null),
    mappedServiceIdentity,
  );
  const serviceCategories = groupMappedServices(mappedServices, competitors);
  const unclassifiedServices = groupByAuthoredName(
    selectedOfferings.filter((offering) => offering.offeringType === "service" && offering.serviceCatalog === null),
    competitors,
  );
  const membershipGroups = groupByAuthoredName(
    selectedOfferings.filter((offering) => offering.offeringType === "membership"),
    competitors,
  );
  const packages = dedupeOfferings(
    selectedOfferings.filter((offering) => offering.offeringType === "package"),
    authoredNameIdentity,
  ).sort((left, right) =>
    left.displayName.localeCompare(right.displayName) ||
    displayCompetitor(competitors, left.competitorId).localeCompare(displayCompetitor(competitors, right.competitorId)));
  const currentOffers = dedupeOfferings(
    selectedOfferings.filter((offering) =>
      offering.offeringType === "offer" && (!offering.validThrough || offering.validThrough >= today)),
    authoredNameIdentity,
  ).sort((left, right) => {
    if (left.validThrough !== right.validThrough) {
      if (!left.validThrough) return 1;
      if (!right.validThrough) return -1;
      return left.validThrough.localeCompare(right.validThrough);
    }
    return displayCompetitor(competitors, left.competitorId).localeCompare(displayCompetitor(competitors, right.competitorId)) ||
      left.displayName.localeCompare(right.displayName);
  });
  const completeCount = selectedCompetitors.filter((competitor) => competitor.crawlStatus === "complete").length;
  const partialCount = selectedCompetitors.filter((competitor) => competitor.crawlStatus === "partial").length;
  const failedCount = selectedCompetitors.filter((competitor) => competitor.crawlStatus === "failed").length;
  const processingCount = selectedCompetitors.filter((competitor) => competitor.crawlStatus === "processing").length;
  const neverCrawledCount = selectedCompetitors.filter((competitor) => competitor.crawlStatus === null).length;
  const pricedCompetitorIds = new Set(selectedOfferings
    .filter((offering) => offering.amountMinMinor !== null)
    .map((offering) => offering.competitorId));
  const latestCompleteCrawlAt = selectedCompetitors
    .flatMap((competitor) => competitor.latestCompleteCrawledAt ? [competitor.latestCompleteCrawledAt] : [])
    .sort()
    .at(-1) ?? null;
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
      <div className="mt-3 grid gap-3 sm:grid-cols-4 xl:grid-cols-7">
        <div><p className="text-xs text-ink-muted">Complete</p><p className="text-xl font-semibold">{completeCount}</p></div>
        <div><p className="text-xs text-ink-muted">Partial</p><p className="text-xl font-semibold">{partialCount}</p></div>
        <div><p className="text-xs text-ink-muted">Failed</p><p className="text-xl font-semibold">{failedCount}</p></div>
        <div><p className="text-xs text-ink-muted">Processing</p><p className="text-xl font-semibold">{processingCount}</p></div>
        <div><p className="text-xs text-ink-muted">Never crawled</p><p className="text-xl font-semibold">{neverCrawledCount}</p></div>
        <div><p className="text-xs text-ink-muted">Priced competitors</p><p className="text-xl font-semibold">{pricedCompetitorIds.size}</p></div>
        <div><p className="text-xs text-ink-muted">Latest complete crawl</p><p className="text-sm font-medium">{latestCompleteCrawlAt ? new Date(latestCompleteCrawlAt).toLocaleDateString() : "Not completed"}</p></div>
      </div>
    </section>
    {!latestCompleteCrawlAt ? <section className="rounded-md border border-line bg-card p-4 text-sm text-ink-muted">No competitor crawl has completed yet.</section> : null}
    {latestCompleteCrawlAt && !pricedCompetitorIds.size ? <section className="rounded-md border border-line bg-card p-4 text-sm text-ink-muted">Completed crawls exist, but no verified public prices are available.</section> : null}

    <section className="space-y-4 rounded-md border border-line bg-card p-4">
      <h2 className="section-title">Published service prices</h2>
      {!serviceCategories.length && !unclassifiedServices.length ? <p className="text-sm text-ink-muted">No verified service prices.</p> : null}
      {serviceCategories.map((category) => <div key={category.label} className="space-y-3">
        <h3 className="font-semibold text-[#16365C]">{category.label}</h3>
        {category.services.map((service) => <div key={service.catalog.id} className="rounded border border-line">
          <h4 className="border-b border-line px-3 py-2 font-medium">{service.catalog.name}</h4>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="text-left text-ink-muted"><tr><th className="px-3 py-2">Competitor</th><th className="px-3 py-2">Published name</th><th className="px-3 py-2">Price</th><th className="px-3 py-2">Market range</th><th className="px-3 py-2">Source</th></tr></thead>
              <tbody>{service.rows.map((offering) => <tr key={offering.id} className="border-t border-line">
                <td className="px-3 py-2">{displayCompetitor(competitors, offering.competitorId)}</td>
                <td className="px-3 py-2">{normalizeMarketOfferingName(offering.displayName) !== normalizeMarketOfferingName(service.catalog.name) ? offering.displayName : <span className="text-ink-muted">Canonical match</span>}{offering.qualifier ? <span className="block text-xs text-ink-muted">{offering.qualifier}</span> : null}</td>
                <td className="px-3 py-2">{offeringPrice(offering)}</td>
                <td className="px-3 py-2">{comparableMarketRange(offering, mappedServices)}</td>
                <td className="px-3 py-2"><a href={offering.sourceUrl} target="_blank" rel="noreferrer" className="text-[#1C4E80] underline">Source</a></td>
              </tr>)}</tbody>
            </table>
          </div>
        </div>)}
      </div>)}
      {unclassifiedServices.length ? <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-[#16365C]">Unclassified services</h3>
          {profile.role === "admin" ? <Link href="/admin/market-data" className="text-sm text-[#1C4E80] underline">Open catalog cleanup</Link> : null}
        </div>
        {unclassifiedServices.map((group) => <div key={normalizeMarketOfferingName(group.displayName)} className="rounded border border-line p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-medium">{group.displayName}</h4><span className="rounded bg-amber-100 px-2 py-1 text-xs text-amber-900">Needs catalog mapping</span></div>
          {group.rows.map((offering) => <p key={offering.id} className="mt-2 text-sm">{displayCompetitor(competitors, offering.competitorId)}: {offering.displayName} · {offeringPrice(offering)} · <a href={offering.sourceUrl} target="_blank" rel="noreferrer" className="text-[#1C4E80] underline">Source</a></p>)}
        </div>)}
      </div> : null}
    </section>

    <section className="rounded-md border border-line bg-card p-4">
      <h2 className="section-title">Memberships</h2>
      {membershipGroups.length ? membershipGroups.map((group) => <div key={normalizeMarketOfferingName(group.displayName)} className="mt-3">
        <h3 className="font-medium text-[#16365C]">{group.displayName}</h3>
        {group.rows.map((offering) => <p key={offering.id} className="mt-1 text-sm">{displayCompetitor(competitors, offering.competitorId)}: {offering.displayName}{offering.qualifier ? ` (${offering.qualifier})` : ""} · {offeringPrice(offering)} · <a href={offering.sourceUrl} target="_blank" rel="noreferrer" className="text-[#1C4E80] underline">Source</a></p>)}
      </div>) : <p className="mt-2 text-sm text-ink-muted">No current verified memberships.</p>}
    </section>

    <section className="rounded-md border border-line bg-card p-4">
      <h2 className="section-title">Packages</h2>
      {packages.length ? packages.map((offering) => <p key={offering.id} className="mt-2 text-sm">{displayCompetitor(competitors, offering.competitorId)}: {offering.displayName}{offering.qualifier ? ` (${offering.qualifier})` : ""} · {offeringPrice(offering)} · <a href={offering.sourceUrl} target="_blank" rel="noreferrer" className="text-[#1C4E80] underline">Source</a></p>) : <p className="mt-2 text-sm text-ink-muted">No verified packages.</p>}
    </section>

    <section className="rounded-md border border-line bg-card p-4">
      <h2 className="section-title">Current offers</h2>
      {currentOffers.length ? currentOffers.map((offering) => <p key={offering.id} className="mt-2 text-sm">{displayCompetitor(competitors, offering.competitorId)}: {offering.displayName} · {offeringPrice(offering)}{offering.validThrough ? ` · valid through ${offering.validThrough}` : ""} · <a href={offering.sourceUrl} target="_blank" rel="noreferrer" className="text-[#1C4E80] underline">Source</a></p>) : <p className="mt-2 text-sm text-ink-muted">No current offers.</p>}
    </section>


    <LockedVeil requiredTier="clarity" amount={0} label="Market service gaps and change history" unlocked={allSections}>{allSections ? <>
      <section className="rounded-md border border-line bg-card p-4">
        <h2 className="section-title">Service gaps</h2>
        {marketIntel.serviceGapAvailable ? marketIntel.tenantServiceCatalog
          .filter((service) => !mappedServices.some((offering) => offering.serviceCatalogId === service.id))
          .sort((left, right) => serviceCategoryLabel(left.category).localeCompare(serviceCategoryLabel(right.category)) || left.name.localeCompare(right.name))
          .map((service) => <p key={service.id} className="mt-2 text-sm">{serviceCategoryLabel(service.category)}: {service.name} is not offered by any selected competitor.</p>) : <p className="mt-2 text-sm text-ink-muted">Map your services before comparing service gaps.</p>}
      </section>
      <section className="rounded-md border border-line bg-card p-4">
        <h2 className="section-title">90-day market changes</h2>
        {selectedChanges.length ? selectedChanges.map((event) => {
          const eventSource = sourceUrl(event.detail);
          return <p key={event.id} className="mt-2 text-sm">{new Date(event.occurredAt).toLocaleDateString()}: {displayCompetitor(competitors, event.competitorId ?? "")} · {detailText(event)}{eventSource ? <> · <a href={eventSource} target="_blank" rel="noreferrer" className="text-[#1C4E80] underline">Source</a></> : null}</p>;
        }) : <p className="mt-2 text-sm text-ink-muted">No market changes in the last 90 days.</p>}
      </section>
    </> : <div className="rounded-md border border-line bg-card p-4 text-sm text-ink-muted">Market service gaps and 90-day market changes require Clarity.</div>}</LockedVeil>
  </div>;
}
