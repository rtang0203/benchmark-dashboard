import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildMarketClassificationCatalog,
  normalizeMarketOfferingName,
  resolveMarketOfferingKeywordCatalog,
} from "./marketIntel";

const MARKET_PAGE_SIZE = 500;
const MARKET_UPDATE_CHUNK_SIZE = 200;

export type AutomaticMarketMappingScope = {
  offeringIds?: readonly string[];
  candidateIds?: readonly string[];
};

export type AutomaticMarketMappingSummary = {
  groups: number;
  offerings: number;
  candidates: number;
};

export type MarketCatalogRow = {
  id: string;
  name: string;
  category: string;
  active: boolean;
};

export type MarketAliasRow = {
  raw_name_key: string;
  service_catalog_id: string;
};

export type MarketInventoryOffering = {
  id: string;
  offering_type: "service";
  display_name: string;
  service_catalog_id: null;
  price_display: string | null;
  amount_min_minor: number | string | null;
  currency: string | null;
  source_url: string;
  competitors: { name: string } | { name: string }[] | null;
};

export type MarketInventoryCandidate = {
  id: string;
  offering_type: "service" | "membership" | "package" | "offer";
  display_name: string;
  qualifier: string | null;
  service_catalog_id: string | null;
  price_type: "none" | "fixed" | "from" | "range";
  price_display: string | null;
  amount_min_minor: number | string | null;
  currency: string | null;
  source_url: string;
  evidence_text: string;
  review_reason: string | null;
  review_status: "pending";
  first_seen_at: string;
  evidence_page_id: string | null;
  competitors: { name: string } | { name: string }[] | null;
};

export type MarketMappingInventory = {
  catalog: MarketCatalogRow[];
  aliases: MarketAliasRow[];
  offerings: MarketInventoryOffering[];
  candidates: MarketInventoryCandidate[];
};

type MarketPageResult<T> = {
  data: T[] | null;
  error: { message: string } | null;
};

export async function readAllMarketRows<T>(
  fetchPage: (from: number, to: number) => PromiseLike<MarketPageResult<T>>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += MARKET_PAGE_SIZE) {
    const { data, error } = await fetchPage(from, from + MARKET_PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < MARKET_PAGE_SIZE) return rows;
  }
}

export async function readMarketMappingInventory(
  supabase: SupabaseClient,
  scope?: AutomaticMarketMappingScope,
): Promise<MarketMappingInventory> {
  const readOfferings = () => {
    if (scope && !(scope.offeringIds?.length)) return Promise.resolve([] as MarketInventoryOffering[]);
    return readAllMarketRows<MarketInventoryOffering>((from, to) => {
      let query = supabase
        .from("competitor_offerings")
        .select("id, offering_type, display_name, service_catalog_id, price_display, amount_min_minor, currency, source_url, competitors(name)")
        .eq("offering_type", "service")
        .is("service_catalog_id", null);
      if (scope) query = query.in("id", [...scope.offeringIds!]);
      return query.order("id").range(from, to);
    });
  };

  const readCandidates = () => {
    if (scope && !(scope.candidateIds?.length)) return Promise.resolve([] as MarketInventoryCandidate[]);
    return readAllMarketRows<MarketInventoryCandidate>((from, to) => {
      let query = supabase
        .from("competitor_offering_candidates")
        .select("id, offering_type, display_name, qualifier, service_catalog_id, price_type, price_display, amount_min_minor, currency, source_url, evidence_text, review_reason, review_status, first_seen_at, evidence_page_id, competitors(name)")
        .eq("review_status", "pending");
      if (scope) query = query.in("id", [...scope.candidateIds!]);
      return query.order("id").range(from, to);
    });
  };

  const [catalog, aliases, offerings, candidates] = await Promise.all([
    readAllMarketRows<MarketCatalogRow>((from, to) =>
      supabase
        .from("service_catalog")
        .select("id, name, category, active")
        .eq("active", true)
        .order("id")
        .range(from, to),
    ),
    readAllMarketRows<MarketAliasRow>((from, to) =>
      supabase
        .from("competitor_service_aliases")
        .select("raw_name_key, service_catalog_id")
        .order("raw_name_key")
        .range(from, to),
    ),
    readOfferings(),
    readCandidates(),
  ]);
  return { catalog, aliases, offerings, candidates };
}

type MappingGroup = {
  displayName: string;
  offeringIds: string[];
  candidateIds: string[];
};

function automaticMappingGroups(inventory: MarketMappingInventory) {
  const aliases = new Set(inventory.aliases.map((alias) => alias.raw_name_key));
  const catalogByName = buildMarketClassificationCatalog(inventory.catalog);
  const groups = new Map<string, MappingGroup>();
  for (const offering of inventory.offerings) {
    const key = normalizeMarketOfferingName(offering.display_name);
    const group = groups.get(key) ?? { displayName: offering.display_name, offeringIds: [], candidateIds: [] };
    group.offeringIds.push(offering.id);
    groups.set(key, group);
  }
  for (const candidate of inventory.candidates) {
    if (candidate.offering_type !== "service" || candidate.service_catalog_id !== null) continue;
    const key = normalizeMarketOfferingName(candidate.display_name);
    const group = groups.get(key) ?? { displayName: candidate.display_name, offeringIds: [], candidateIds: [] };
    group.candidateIds.push(candidate.id);
    groups.set(key, group);
  }

  return Array.from(groups, ([key, group]) => ({
    key,
    group,
    catalog: aliases.has(key) ? null : resolveMarketOfferingKeywordCatalog(group.displayName, catalogByName),
    hasAlias: aliases.has(key),
  })).sort((left, right) => left.key.localeCompare(right.key));
}

function chunks(ids: readonly string[]): string[][] {
  const sorted = [...ids].sort();
  const result: string[][] = [];
  for (let index = 0; index < sorted.length; index += MARKET_UPDATE_CHUNK_SIZE) {
    result.push(sorted.slice(index, index + MARKET_UPDATE_CHUNK_SIZE));
  }
  return result;
}

export async function applyAutomaticMarketMappingsWithClient(
  supabase: SupabaseClient,
  scope?: AutomaticMarketMappingScope,
): Promise<AutomaticMarketMappingSummary> {
  const inventory = await readMarketMappingInventory(supabase, scope);
  const matchedGroups = automaticMappingGroups(inventory).filter((group) => group.catalog !== null);
  const updates = new Map<string, { offeringIds: string[]; candidateIds: string[] }>();
  for (const matched of matchedGroups) {
    const target = updates.get(matched.catalog!.id) ?? { offeringIds: [], candidateIds: [] };
    target.offeringIds.push(...matched.group.offeringIds);
    target.candidateIds.push(...matched.group.candidateIds);
    updates.set(matched.catalog!.id, target);
  }

  for (const [catalogId, target] of [...updates].sort(([left], [right]) => left.localeCompare(right))) {
    for (const ids of chunks(target.offeringIds)) {
      const { error } = await supabase
        .from("competitor_offerings")
        .update({ service_catalog_id: catalogId })
        .eq("offering_type", "service")
        .is("service_catalog_id", null)
        .in("id", ids);
      if (error) throw new Error(error.message);
    }
    for (const ids of chunks(target.candidateIds)) {
      const { error } = await supabase
        .from("competitor_offering_candidates")
        .update({ service_catalog_id: catalogId })
        .eq("offering_type", "service")
        .eq("review_status", "pending")
        .is("service_catalog_id", null)
        .in("id", ids);
      if (error) throw new Error(error.message);
    }
  }

  return {
    groups: matchedGroups.length,
    offerings: matchedGroups.reduce((total, matched) => total + matched.group.offeringIds.length, 0),
    candidates: matchedGroups.reduce((total, matched) => total + matched.group.candidateIds.length, 0),
  };
}

export function partitionMarketMappingGroups(inventory: MarketMappingInventory) {
  return automaticMappingGroups(inventory);
}
