import { config } from "dotenv";
config({ path: ".env.local" });

import { randomUUID } from "crypto";
import { readFileSync } from "fs";
import { createClient } from "@supabase/supabase-js";
import {
  buildMarketClassificationCatalog,
  classifyMarketOfferingKeywords,
  normalizeMarketOfferingName,
  resolveMarketOfferingKeywordCatalog,
  validateMarketClassificationRules,
} from "../lib/marketIntel";
import {
  applyAutomaticMarketMappingsWithClient,
  readAllMarketRows,
} from "../lib/marketIntelAdmin";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !secretKey || !publishableKey) {
  throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
}
const supabase = createClient(url, secretKey, { auth: { persistSession: false } });
const publicClient = createClient(url, publishableKey, { auth: { persistSession: false } });

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertThrows(callback: () => unknown, message: string) {
  try {
    callback();
  } catch {
    return;
  }
  throw new Error(message);
}

async function main() {
  const marker = randomUUID().slice(0, 8);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiredDate = new Date(now.getTime() - 86400000).toISOString().slice(0, 10);
  const competitorIds: string[] = [];
  const rawAliasName = `Fixture & Facial ${marker}`;
  const rawAliasVariant = `Fixture and Facial ${marker}`;
  const rawNameKey = normalizeMarketOfferingName(rawAliasName);

  try {
    const matrix = JSON.parse(
      readFileSync("tests/competitor_intel/fixtures/market-intel-classification.json", "utf8"),
    ) as { name: string; expectedTarget: string | null }[];
    assertThrows(
      () => validateMarketClassificationRules({}),
      "non-array classification rules were accepted",
    );
    assertThrows(
      () => validateMarketClassificationRules([
        { target: "Facial", required: ["facial"], excluded: [], extra: true },
      ]),
      "classification rule with extra keys was accepted",
    );
    assertThrows(
      () => validateMarketClassificationRules([
        { target: "Facial", required: ["facial", "spa"], excluded: [] },
        { target: "Facial", required: ["spa", "facial"], excluded: [] },
      ]),
      "duplicate classification rule triple was accepted",
    );

    const inMemoryRows = Array.from({ length: 1205 }, (_, id) => ({ id }));
    const pageRanges: [number, number][] = [];
    const pagedRows = await readAllMarketRows(async (from, to) => {
      pageRanges.push([from, to]);
      return { data: inMemoryRows.slice(from, to + 1), error: null };
    });
    assert(pagedRows.length === 1205 && pagedRows.every((row, index) => row.id === index), "paged market reader lost row order");
    assert(
      JSON.stringify(pageRanges) === JSON.stringify([[0, 499], [500, 999], [1000, 1499]]),
      "paged market reader requested unexpected ranges",
    );

    const completeCatalogResult = await supabase
      .from("service_catalog")
      .select("id, name, category")
      .eq("active", true)
      .order("id");
    if (completeCatalogResult.error) throw new Error(completeCatalogResult.error.message);
    const completeCatalog = completeCatalogResult.data;
    const classificationCatalog = buildMarketClassificationCatalog(completeCatalog);
    for (const testCase of matrix) {
      const classification = classifyMarketOfferingKeywords(testCase.name);
      const target = classification.status === "matched" ? classification.targetCatalogName : null;
      assert(target === testCase.expectedTarget, `TypeScript classification mismatch for ${testCase.name}`);
      const resolved = resolveMarketOfferingKeywordCatalog(testCase.name, classificationCatalog);
      assert(resolved?.name === testCase.expectedTarget || (!resolved && testCase.expectedTarget === null), `TypeScript catalog resolution mismatch for ${testCase.name}`);
    }
    const withoutFacial = completeCatalog.filter((row) => row.name !== "Facial");
    assertThrows(
      () => buildMarketClassificationCatalog(withoutFacial),
      "missing classification catalog target was accepted",
    );
    const inactiveFacialInput = completeCatalog.filter((row) => row.name !== "Facial");
    assertThrows(
      () => buildMarketClassificationCatalog(inactiveFacialInput),
      "inactive classification catalog target was accepted",
    );
    const facial = completeCatalog.find((row) => row.name === "Facial");
    assert(facial, "Facial catalog fixture missing");
    assertThrows(
      () => buildMarketClassificationCatalog([...completeCatalog, { ...facial, id: randomUUID() }]),
      "duplicate classification catalog target was accepted",
    );
    const catalogResult = await supabase
      .from("service_catalog")
      .select("id, name, category")
      .eq("active", true)
      .not("category", "in", "(membership,package)")
      .order("name")
      .limit(1)
      .single<{ id: string; name: string; category: string }>();
    if (catalogResult.error || !catalogResult.data) {
      throw new Error(catalogResult.error?.message ?? "active service catalog item missing");
    }
    const serviceCatalogId = catalogResult.data.id;

    const competitorResult = await supabase
      .from("competitors")
      .insert([
        { name: `Market Intel Complete ${marker}`, place_id: `market-complete-${marker}`, website: "https://complete.fixture.example", updated_at: nowIso },
        { name: `Market Intel Partial ${marker}`, place_id: `market-partial-${marker}`, website: "https://partial.fixture.example", updated_at: nowIso },
        { name: `Market Intel Failed ${marker}`, place_id: `market-failed-${marker}`, website: "https://failed.fixture.example", updated_at: nowIso },
        { name: `Market Intel Never ${marker}`, place_id: `market-never-${marker}`, website: "https://never.fixture.example", updated_at: nowIso },
      ])
      .select("id, name");
    if (competitorResult.error || competitorResult.data?.length !== 4) {
      throw new Error(competitorResult.error?.message ?? "competitor fixture insert failed");
    }
    competitorIds.push(...competitorResult.data.map((row) => row.id));
    const competitorIdByStatus = new Map(competitorResult.data.map((row) => {
      const status = row.name.split(" ")[2].toLowerCase();
      return [status, row.id];
    }));
    const completeId = competitorIdByStatus.get("complete");
    const partialId = competitorIdByStatus.get("partial");
    const failedId = competitorIdByStatus.get("failed");
    assert(completeId && partialId && failedId, "fixture competitor status IDs missing");

    await supabase.from("competitor_markets").insert(competitorIds.map((competitorId) => ({
      competitor_id: competitorId,
      metro: "Chicago, IL",
      metro_key: "chicago, il",
    }))).throwOnError();
    await supabase.from("competitor_crawl_runs").insert([
      { competitor_id: completeId, status: "complete", completed_at: nowIso, pages_attempted: 2, pages_succeeded: 2, errors: [] },
      { competitor_id: partialId, status: "partial", completed_at: nowIso, pages_attempted: 2, pages_succeeded: 1, errors: [{ message: "fixture partial" }] },
      { competitor_id: failedId, status: "failed", completed_at: nowIso, pages_attempted: 1, pages_succeeded: 0, errors: [{ message: "fixture failed" }] },
    ]).throwOnError();

    const sourceUrl = "https://complete.fixture.example/pricing";
    const baseOffering = {
      competitor_id: completeId,
      offering_type: "service",
      qualifier: null,
      service_catalog_id: null,
      price_type: "fixed",
      amount_min_minor: 1200,
      amount_max_minor: null,
      currency: "USD",
      price_unit: "unit",
      package_quantity: null,
      original_amount_minor: null,
      valid_from: null,
      valid_through: null,
      price_display: "$12 per unit",
      source_url: sourceUrl,
      evidence_text: "Fixture facial $12 per unit",
      first_published_at: nowIso,
      last_seen_at: nowIso,
    };
    const offeringResult = await supabase.from("competitor_offerings").insert([
      { ...baseOffering, offering_key: `service:fixture-and-facial-${marker}:base:unit:0`, display_name: rawAliasName, source_fingerprint: randomUUID() },
      { ...baseOffering, offering_key: `service:fixture-and-facial-variant-${marker}:base:unit:0`, display_name: rawAliasVariant, source_fingerprint: randomUUID() },
      { ...baseOffering, offering_key: `service:fixture-session-${marker}:base:session:0`, display_name: rawAliasName, price_unit: "session", price_display: "$12 per session", source_fingerprint: randomUUID() },
      { ...baseOffering, offering_key: `service:mystery-${marker}:base:unit:0`, display_name: `Branded Mystery ${marker}`, source_fingerprint: randomUUID() },
      { ...baseOffering, offering_key: `membership:silver-${marker}:base:month:0`, offering_type: "membership", display_name: "Silver", price_unit: "month", amount_min_minor: 9900, price_display: "$99 monthly", source_fingerprint: randomUUID() },
      { ...baseOffering, offering_key: `membership:gold-${marker}:base:month:0`, offering_type: "membership", display_name: "Gold", price_unit: "month", amount_min_minor: 14900, price_display: "$149 monthly", source_fingerprint: randomUUID() },
      { ...baseOffering, offering_key: `offer:expired-${marker}:base:total:0`, offering_type: "offer", display_name: `Expired Fixture Offer ${marker}`, price_unit: "total", amount_min_minor: 5000, valid_through: expiredDate, price_display: "$50", source_fingerprint: randomUUID() },
    ]).select("id, offering_key");
    if (offeringResult.error || offeringResult.data?.length !== 7) {
      throw new Error(offeringResult.error?.message ?? "offering fixture insert failed");
    }
    const aliasOfferingIds = offeringResult.data
      .filter((row) => row.offering_key.startsWith("service:fixture-and-facial-"))
      .map((row) => row.id);
    assert(aliasOfferingIds.length === 2, "two alias offering fixtures were not created");
    const hydraFacial = completeCatalog.find((row) => row.name === "HydraFacial");
    assert(hydraFacial, "HydraFacial catalog fixture missing");
    const automaticName = `Deluxe HydraFacial Fixture ${marker}`;
    const conflictName = `Massage and Facial Combo Fixture ${marker}`;
    const automaticOfferingResult = await supabase.from("competitor_offerings").insert([
      {
        ...baseOffering,
        offering_key: `service:automatic-hydrafacial-${marker}:base:unit:0`,
        display_name: automaticName,
        source_fingerprint: randomUUID(),
      },
      {
        ...baseOffering,
        offering_key: `service:automatic-conflict-${marker}:base:unit:0`,
        display_name: conflictName,
        source_fingerprint: randomUUID(),
      },
    ]).select("id, display_name");
    if (automaticOfferingResult.error || automaticOfferingResult.data?.length !== 2) {
      throw new Error(automaticOfferingResult.error?.message ?? "automatic offering fixtures failed");
    }
    const automaticOfferingId = automaticOfferingResult.data.find((row) => row.display_name === automaticName)?.id;
    const conflictOfferingId = automaticOfferingResult.data.find((row) => row.display_name === conflictName)?.id;
    assert(automaticOfferingId && conflictOfferingId, "automatic offering fixture IDs missing");

    const equivalentResult = await supabase.from("competitor_offerings").insert({
      ...baseOffering,
      competitor_id: partialId,
      offering_key: `service:equivalent-${marker}:base:unit:0`,
      display_name: catalogResult.data.name,
      service_catalog_id: serviceCatalogId,
      source_url: "https://partial.fixture.example/pricing",
      source_fingerprint: randomUUID(),
    }).select("id").single<{ id: string }>();
    if (equivalentResult.error || !equivalentResult.data) {
      throw new Error(equivalentResult.error?.message ?? "equivalent price fixture insert failed");
    }

    const candidateResult = await supabase.from("competitor_offering_candidates").insert({
      competitor_id: completeId,
      offering_key: `service:fixture-candidate-${marker}:base:unit:0`,
      offering_type: "service",
      display_name: rawAliasVariant,
      qualifier: null,
      service_catalog_id: null,
      price_type: "fixed",
      amount_min_minor: 1200,
      amount_max_minor: null,
      currency: "USD",
      price_unit: "unit",
      package_quantity: null,
      original_amount_minor: null,
      valid_from: null,
      valid_through: null,
      price_display: "$12 per unit",
      source_url: sourceUrl,
      evidence_text: "Fixture facial candidate $12 per unit",
      source_fingerprint: randomUUID(),
      review_status: "pending",
      review_reason: "fixture_review",
      first_seen_at: nowIso,
      last_seen_at: nowIso,
    }).select("id").single<{ id: string }>();
    if (candidateResult.error || !candidateResult.data) {
      throw new Error(candidateResult.error?.message ?? "candidate fixture insert failed");
    }
    const automaticCandidateResult = await supabase.from("competitor_offering_candidates").insert({
      competitor_id: completeId,
      offering_key: `service:automatic-candidate-${marker}:base:unit:0`,
      offering_type: "service",
      display_name: automaticName,
      qualifier: null,
      service_catalog_id: null,
      price_type: "fixed",
      amount_min_minor: 1200,
      amount_max_minor: null,
      currency: "USD",
      price_unit: "unit",
      package_quantity: null,
      original_amount_minor: null,
      valid_from: null,
      valid_through: null,
      price_display: "$12 per unit",
      source_url: sourceUrl,
      evidence_text: `${automaticName} $12 per unit`,
      source_fingerprint: randomUUID(),
      review_status: "pending",
      review_reason: "fixture_review",
      first_seen_at: nowIso,
      last_seen_at: nowIso,
    }).select("id").single<{ id: string }>();
    if (automaticCandidateResult.error || !automaticCandidateResult.data) {
      throw new Error(automaticCandidateResult.error?.message ?? "automatic candidate fixture failed");
    }

    const automaticSummary = await applyAutomaticMarketMappingsWithClient(supabase, {
      offeringIds: [automaticOfferingId, conflictOfferingId],
      candidateIds: [automaticCandidateResult.data.id],
    });
    assert(
      automaticSummary.groups === 1 &&
        automaticSummary.offerings === 1 &&
        automaticSummary.candidates === 1,
      "automatic mapping summary was not exact",
    );
    const [automaticOfferingsRead, automaticCandidateRead, automaticAliasRead] = await Promise.all([
      supabase
        .from("competitor_offerings")
        .select("id, service_catalog_id")
        .in("id", [automaticOfferingId, conflictOfferingId]),
      supabase
        .from("competitor_offering_candidates")
        .select("service_catalog_id, review_status")
        .eq("id", automaticCandidateResult.data.id)
        .single(),
      supabase
        .from("competitor_service_aliases")
        .select("raw_name_key")
        .eq("raw_name_key", normalizeMarketOfferingName(automaticName))
        .maybeSingle(),
    ]);
    for (const result of [automaticOfferingsRead, automaticCandidateRead, automaticAliasRead]) {
      if (result.error) throw new Error(result.error.message);
    }
    const mappedAutomaticOffering = automaticOfferingsRead.data?.find((row) => row.id === automaticOfferingId);
    const unmappedConflictOffering = automaticOfferingsRead.data?.find((row) => row.id === conflictOfferingId);
    assert(mappedAutomaticOffering?.service_catalog_id === hydraFacial.id, "automatic offering target missing");
    assert(unmappedConflictOffering?.service_catalog_id === null, "conflicting offering was automatically mapped");
    assert(
      automaticCandidateRead.data?.service_catalog_id === hydraFacial.id &&
        automaticCandidateRead.data?.review_status === "pending",
      "automatic pending candidate mapping was not retained",
    );
    assert(automaticAliasRead.data === null, "automatic mapping created an alias");

    const changedOfferingId = aliasOfferingIds[0];
    await supabase.from("competitor_events").insert({
      competitor_id: completeId,
      offering_id: changedOfferingId,
      event_type: "competitor_price_changed",
      occurred_at: nowIso,
      detail: {
        offering_key: `service:fixture-and-facial-${marker}:base:unit:0`,
        display_name: rawAliasName,
        old_price: "$10 per unit",
        new_price: "$12 per unit",
        source_url: sourceUrl,
      },
      source_fingerprint: `competitor_price_changed:${randomUUID()}`,
    }).throwOnError();

    const publicRpcResult = await publicClient.rpc("map_competitor_service_alias", {
      p_raw_name_key: rawNameKey,
      p_service_catalog_id: serviceCatalogId,
      p_reviewer_id: null,
      p_offering_ids: aliasOfferingIds,
      p_candidate_ids: [candidateResult.data.id],
    });
    assert(publicRpcResult.error, "mapping RPC unexpectedly executable with the publishable key");

    const mappingResult = await supabase.rpc("map_competitor_service_alias", {
      p_raw_name_key: rawNameKey,
      p_service_catalog_id: serviceCatalogId,
      p_reviewer_id: null,
      p_offering_ids: aliasOfferingIds,
      p_candidate_ids: [candidateResult.data.id],
    });
    if (mappingResult.error) throw new Error(mappingResult.error.message);

    const [aliasResult, mappedOfferingsResult, mappedCandidateResult, eventResult, statusResult] = await Promise.all([
      supabase.from("competitor_service_aliases").select("service_catalog_id").eq("raw_name_key", rawNameKey).single(),
      supabase.from("competitor_offerings").select("id, service_catalog_id").in("id", aliasOfferingIds),
      supabase.from("competitor_offering_candidates").select("service_catalog_id, review_status").eq("id", candidateResult.data.id).single(),
      supabase.from("competitor_events").select("detail").eq("offering_id", changedOfferingId).eq("event_type", "competitor_price_changed").single(),
      supabase.from("competitor_crawl_runs").select("competitor_id, status").in("competitor_id", competitorIds),
    ]);
    for (const result of [aliasResult, mappedOfferingsResult, mappedCandidateResult, eventResult, statusResult]) {
      if (result.error) throw new Error(result.error.message);
    }
    assert(aliasResult.data?.service_catalog_id === serviceCatalogId, "service alias was not stored");
    assert(mappedOfferingsResult.data?.length === 2 && mappedOfferingsResult.data.every((row) => row.service_catalog_id === serviceCatalogId), "current offerings were not mapped atomically");
    assert(mappedCandidateResult.data?.service_catalog_id === serviceCatalogId && mappedCandidateResult.data.review_status === "pending", "pending candidate mapping was not retained");
    assert(eventResult.data?.detail?.old_price === "$10 per unit" && eventResult.data?.detail?.new_price === "$12 per unit", "price change detail missing");
    assert(statusResult.data?.some((row) => row.status === "complete") && statusResult.data.some((row) => row.status === "partial") && statusResult.data.some((row) => row.status === "failed"), "crawl status fixtures missing");

    console.log("market-intel-check passed");
  } finally {
    await supabase.from("competitor_service_aliases").delete().eq("raw_name_key", rawNameKey);
    if (competitorIds.length) await supabase.from("competitors").delete().in("id", competitorIds);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
