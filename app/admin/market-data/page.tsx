import Link from "next/link";
import { redirect } from "next/navigation";
import { assertAdmin, getCurrentProfile } from "@/lib/data";
import { normalizeMarketOfferingName } from "@/lib/marketIntel";
import {
  partitionMarketMappingGroups,
  readMarketMappingInventory,
  type MarketInventoryCandidate,
  type MarketInventoryOffering,
} from "@/lib/marketIntelAdmin";
import { serviceCategoryLabel } from "@/lib/serviceCategories";
import { createServiceClient } from "@/lib/supabase/service";
import {
  applyAutomaticMarketMappings,
  approveObservation,
  mapPublishedOfferings,
  rejectObservation,
} from "./actions";

type SearchParams = {
  q?: string | string[];
  page?: string | string[];
  candidatePage?: string | string[];
};

type CleanupRow = {
  id: string;
  kind: "offering" | "candidate";
  displayName: string;
  competitorName: string;
  priceDisplay: string;
  sourceUrl: string;
};

function relatedCompetitorName(relation: MarketInventoryOffering["competitors"]): string {
  const competitor = Array.isArray(relation) ? relation[0] : relation;
  return competitor?.name ?? "Unknown competitor";
}

function cleanupPrice(row: MarketInventoryOffering | MarketInventoryCandidate): string {
  if (row.price_display) return row.price_display;
  if (row.amount_min_minor === null) return "Public price unavailable";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: row.currency ?? "USD",
  }).format(Number(row.amount_min_minor) / 100);
}

function pageNumber(value: string | string[] | undefined, totalItems: number, pageSize: number): number {
  const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : 1;
  const lastPage = Math.max(1, Math.ceil(totalItems / pageSize));
  return Math.min(Math.max(parsed, 1), lastPage);
}

function marketDataHref(values: { q: string; page: number; candidatePage: number }): string {
  const params = new URLSearchParams();
  if (values.q) params.set("q", values.q);
  if (values.page > 1) params.set("page", String(values.page));
  if (values.candidatePage > 1) params.set("candidatePage", String(values.candidatePage));
  const query = params.toString();
  return `/admin/market-data${query ? `?${query}` : ""}`;
}

export default async function MarketDataAdminPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  try {
    assertAdmin(profile);
  } catch {
    redirect("/");
  }

  const query = await searchParams;
  const searchQuery = typeof query.q === "string" ? query.q.trim() : "";
  const normalizedQuery = normalizeMarketOfferingName(searchQuery);
  const supabase = createServiceClient();
  const inventory = await readMarketMappingInventory(supabase);
  const catalog = [...inventory.catalog].sort(
    (left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id),
  );
  const activeCatalogIds = new Set(catalog.map((service) => service.id));
  const mappingGroups = partitionMarketMappingGroups(inventory);

  const cleanupRows: CleanupRow[] = [
    ...inventory.offerings.map((row) => ({
      id: row.id,
      kind: "offering" as const,
      displayName: row.display_name,
      competitorName: relatedCompetitorName(row.competitors),
      priceDisplay: cleanupPrice(row),
      sourceUrl: row.source_url,
    })),
    ...inventory.candidates
      .filter((row) => row.offering_type === "service" && row.service_catalog_id === null)
      .map((row) => ({
        id: row.id,
        kind: "candidate" as const,
        displayName: row.display_name,
        competitorName: relatedCompetitorName(row.competitors),
        priceDisplay: cleanupPrice(row),
        sourceUrl: row.source_url,
      })),
  ];
  const rowsByKey = new Map<string, CleanupRow[]>();
  for (const row of cleanupRows) {
    const key = normalizeMarketOfferingName(row.displayName);
    rowsByKey.set(key, [...(rowsByKey.get(key) ?? []), row]);
  }
  for (const rows of rowsByKey.values()) {
    rows.sort(
      (left, right) =>
        left.competitorName.localeCompare(right.competitorName) || left.displayName.localeCompare(right.displayName),
    );
  }

  const automaticGroups = mappingGroups.filter((group) => group.catalog !== null);
  const aliasedGroups = mappingGroups.filter((group) => group.hasAlias);
  const manualGroups = mappingGroups
    .filter((group) => !group.hasAlias && group.catalog === null)
    .map((group) => ({ ...group, rows: rowsByKey.get(group.key) ?? [] }))
    .filter((group) => {
      if (!normalizedQuery) return true;
      return (
        group.key.includes(normalizedQuery) ||
        group.rows.some(
          (row) =>
            row.displayName.toLowerCase().includes(searchQuery.toLowerCase()) ||
            row.competitorName.toLowerCase().includes(searchQuery.toLowerCase()),
        )
      );
    });

  const manualPageSize = 50;
  const currentPage = pageNumber(query.page, manualGroups.length, manualPageSize);
  const visibleManualGroups = manualGroups.slice(
    (currentPage - 1) * manualPageSize,
    currentPage * manualPageSize,
  );
  const manualLastPage = Math.max(1, Math.ceil(manualGroups.length / manualPageSize));

  const candidatePageSize = 25;
  const currentCandidatePage = pageNumber(query.candidatePage, inventory.candidates.length, candidatePageSize);
  const visibleCandidates = inventory.candidates.slice(
    (currentCandidatePage - 1) * candidatePageSize,
    currentCandidatePage * candidatePageSize,
  );
  const candidateLastPage = Math.max(1, Math.ceil(inventory.candidates.length / candidatePageSize));
  const automaticRows = automaticGroups.reduce(
    (total, group) => total + group.group.offeringIds.length + group.group.candidateIds.length,
    0,
  );

  return (
    <main className="min-h-screen bg-canvas p-6 text-ink">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-[#16365C]">Market data review</h1>
            <p className="mt-1 text-sm text-ink-muted">Classify published services and review source-backed competitor facts.</p>
          </div>
          <Link href="/admin" className="rounded border border-line px-3 py-2 text-sm text-[#1C4E80]">Admin home</Link>
        </header>

        <section className="rounded-md border border-line bg-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="section-title">Automatic keyword matches</h2>
              <p className="mt-1 text-sm text-ink-muted">
                {automaticGroups.length} group{automaticGroups.length === 1 ? "" : "s"}, {automaticRows} current row{automaticRows === 1 ? "" : "s"}
              </p>
            </div>
            <form action={applyAutomaticMarketMappings}>
              <button disabled={!automaticGroups.length} className="rounded bg-[#16365C] px-3 py-2 text-sm text-white disabled:opacity-50">
                Apply automatic matches
              </button>
            </form>
          </div>
          {automaticGroups.length ? (
            <details className="mt-3 rounded border border-line p-3 text-sm">
              <summary className="cursor-pointer font-medium text-[#16365C]">Preview automatic mappings</summary>
              <div className="mt-2 divide-y divide-line">
                {automaticGroups.map((group) => (
                  <div key={group.key} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>{group.group.displayName}</span>
                    <span className="text-ink-muted">
                      {serviceCategoryLabel(group.catalog!.category)}: {group.catalog!.name} · {group.group.offeringIds.length + group.group.candidateIds.length} row{group.group.offeringIds.length + group.group.candidateIds.length === 1 ? "" : "s"}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </section>

        {aliasedGroups.length ? (
          <section className="rounded-md border border-line bg-card p-4">
            <h2 className="section-title">Reviewed aliases</h2>
            <p className="mt-1 text-sm text-ink-muted">Reviewed alias will apply on the next crawl.</p>
            <details className="mt-3 rounded border border-line p-3 text-sm">
              <summary className="cursor-pointer">{aliasedGroups.length} aliased unmapped group{aliasedGroups.length === 1 ? "" : "s"}</summary>
              <div className="mt-2 divide-y divide-line">
                {aliasedGroups.map((group) => (
                  <div key={group.key} className="flex justify-between gap-2 py-2">
                    <span>{group.group.displayName}</span>
                    <span className="text-ink-muted">{group.group.offeringIds.length + group.group.candidateIds.length} row{group.group.offeringIds.length + group.group.candidateIds.length === 1 ? "" : "s"}</span>
                  </div>
                ))}
              </div>
            </details>
          </section>
        ) : null}

        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="section-title">Published service cleanup</h2>
              <p className="mt-1 text-sm text-ink-muted">Map direct synonyms only. Conflicts and unclear treatments stay unclassified.</p>
            </div>
            <form className="flex gap-2">
              <input name="q" defaultValue={searchQuery} placeholder="Name or competitor" className="rounded border border-line bg-card px-3 py-2 text-sm" />
              <input type="hidden" name="candidatePage" value={currentCandidatePage} />
              <button className="rounded border border-line px-3 py-2 text-sm text-[#1C4E80]">Search</button>
            </form>
          </div>
          {!visibleManualGroups.length ? (
            <div className="rounded-md border border-line bg-card p-6 text-sm text-ink-muted">No manual cleanup groups match this search.</div>
          ) : visibleManualGroups.map((group) => {
            const rawNames = Array.from(new Set(group.rows.map((row) => row.displayName))).sort();
            return (
              <article key={group.key} className="rounded-md border border-line bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-[#16365C]">{rawNames.join(" / ")}</h3>
                    <p className="text-xs text-ink-muted">Normalized key: {group.key} · {group.rows.length} current row{group.rows.length === 1 ? "" : "s"}</p>
                  </div>
                  <span className="rounded bg-amber-100 px-2 py-1 text-xs text-amber-900">Unclassified</span>
                </div>
                <div className="mt-3 divide-y divide-line rounded border border-line">
                  {group.rows.map((row) => (
                    <div key={`${row.kind}:${row.id}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                      <span>{row.competitorName}: {row.displayName} · {row.priceDisplay}{row.kind === "candidate" ? " · pending review" : ""}</span>
                      <a href={row.sourceUrl} target="_blank" rel="noreferrer" className="break-all text-[#1C4E80] underline">Source</a>
                    </div>
                  ))}
                </div>
                <form action={mapPublishedOfferings} className="mt-3 flex flex-wrap gap-2">
                  <input type="hidden" name="rawNameKey" value={group.key} />
                  {group.rows.map((row) => <input key={`${row.kind}:${row.id}`} type="hidden" name={row.kind === "offering" ? "offeringIds" : "candidateIds"} value={row.id} />)}
                  <select required name="serviceCatalogId" defaultValue="" className="min-w-64 rounded border border-line bg-canvas px-2 py-2 text-sm">
                    <option value="" disabled>Map exact synonym to...</option>
                    {catalog.map((service) => <option key={service.id} value={service.id}>{serviceCategoryLabel(service.category)}: {service.name}</option>)}
                  </select>
                  <button className="rounded bg-[#16365C] px-3 py-2 text-sm text-white">Map entire group</button>
                </form>
              </article>
            );
          })}
          {manualLastPage > 1 ? (
            <nav className="flex items-center justify-between text-sm">
              {currentPage > 1 ? <Link className="text-[#1C4E80] underline" href={marketDataHref({ q: searchQuery, page: currentPage - 1, candidatePage: currentCandidatePage })}>Previous cleanup page</Link> : <span />}
              <span>Page {currentPage} of {manualLastPage}</span>
              {currentPage < manualLastPage ? <Link className="text-[#1C4E80] underline" href={marketDataHref({ q: searchQuery, page: currentPage + 1, candidatePage: currentCandidatePage })}>Next cleanup page</Link> : <span />}
            </nav>
          ) : null}
        </section>

        <section className="space-y-4">
          <div>
            <h2 className="section-title">Candidate queue</h2>
            <p className="mt-1 text-sm text-ink-muted">Approve exact evidence or reject ambiguous candidates individually.</p>
          </div>
          {!visibleCandidates.length ? (
            <div className="rounded-md border border-line bg-card p-6 text-sm text-ink-muted">No pending market candidates.</div>
          ) : visibleCandidates.map((candidate) => (
            <article key={candidate.id} className="rounded-md border border-line bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-[#16365C]">{relatedCompetitorName(candidate.competitors)}: {candidate.display_name}</h3>
                  <p className="text-sm text-ink-muted">{candidate.offering_type}{candidate.qualifier ? ` · ${candidate.qualifier}` : ""} · {candidate.price_display ?? (candidate.price_type === "none" ? "Availability only" : "Unparsed price")} · captured {new Date(candidate.first_seen_at).toLocaleString()}</p>
                </div>
                <span className="rounded bg-amber-100 px-2 py-1 text-xs text-amber-900">{candidate.review_reason ?? "review required"}</span>
              </div>
              <a className="mt-3 block break-all text-sm text-[#1C4E80] underline" href={candidate.source_url} target="_blank" rel="noreferrer">{candidate.source_url}</a>
              <blockquote className="mt-3 border-l-2 border-[#c9a14a] pl-3 text-sm text-ink-muted">{candidate.evidence_text}</blockquote>
              <div className="mt-3 flex flex-wrap gap-2">
                {candidate.evidence_page_id ? <Link href={`/admin/market-data/archive/${candidate.evidence_page_id}`} className="rounded border border-line px-3 py-2 text-sm">Inspect archive</Link> : null}
                <form action={approveObservation} className="flex gap-2">
                  <input type="hidden" name="observationId" value={candidate.id} />
                  <select name="serviceCatalogId" defaultValue={candidate.service_catalog_id && activeCatalogIds.has(candidate.service_catalog_id) ? candidate.service_catalog_id : ""} className="rounded border border-line bg-canvas px-2 text-sm">
                    <option value="">No catalog mapping</option>
                    {catalog.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
                  </select>
                  <button className="rounded bg-[#16365C] px-3 py-2 text-sm text-white">Approve</button>
                </form>
                <form action={rejectObservation} className="flex gap-2">
                  <input type="hidden" name="observationId" value={candidate.id} />
                  <input required name="reviewNote" placeholder="Rejection note" className="rounded border border-line px-2 text-sm" />
                  <button className="rounded border border-red-300 px-3 py-2 text-sm text-red-700">Reject</button>
                </form>
              </div>
            </article>
          ))}
          {candidateLastPage > 1 ? (
            <nav className="flex items-center justify-between text-sm">
              {currentCandidatePage > 1 ? <Link className="text-[#1C4E80] underline" href={marketDataHref({ q: searchQuery, page: currentPage, candidatePage: currentCandidatePage - 1 })}>Previous candidate page</Link> : <span />}
              <span>Page {currentCandidatePage} of {candidateLastPage}</span>
              {currentCandidatePage < candidateLastPage ? <Link className="text-[#1C4E80] underline" href={marketDataHref({ q: searchQuery, page: currentPage, candidatePage: currentCandidatePage + 1 })}>Next candidate page</Link> : <span />}
            </nav>
          ) : null}
        </section>
      </div>
    </main>
  );
}
