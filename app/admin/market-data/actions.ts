"use server";

import { revalidatePath } from "next/cache";
import { assertAdmin, requireCurrentProfile } from "@/lib/data";
import { createServiceClient } from "@/lib/supabase/service";
import { normalizeMarketOfferingName } from "@/lib/marketIntel";
import { applyAutomaticMarketMappingsWithClient } from "@/lib/marketIntelAdmin";

export async function approveObservation(formData: FormData): Promise<void> {
  const profile = await requireCurrentProfile();
  assertAdmin(profile);
  const candidateId = String(formData.get("observationId") ?? "");
  const serviceCatalogId = String(formData.get("serviceCatalogId") ?? "") || null;
  if (!candidateId) throw new Error("Candidate is required.");
  const supabase = createServiceClient();
  const { data: candidate, error: readError } = await supabase
    .from("competitor_offering_candidates")
    .select("display_name")
    .eq("id", candidateId)
    .eq("review_status", "pending")
    .single();
  if (readError || !candidate) throw new Error(readError?.message ?? "Pending candidate not found.");
  if (serviceCatalogId) {
    const rawNameKey = normalizeMarketOfferingName(candidate.display_name);
    const { error: aliasError } = await supabase
      .from("competitor_service_aliases")
      .upsert({ raw_name_key: rawNameKey, service_catalog_id: serviceCatalogId, reviewed_by: profile.id });
    if (aliasError) throw new Error(aliasError.message);
    const { error: candidateError } = await supabase
      .from("competitor_offering_candidates")
      .update({ service_catalog_id: serviceCatalogId })
      .eq("id", candidateId);
    if (candidateError) throw new Error(candidateError.message);
  }
  const { error } = await supabase.rpc("publish_competitor_candidate", {
    p_candidate_id: candidateId,
    p_reviewer_id: profile.id,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/admin/market-data");
  revalidatePath("/");
}

export async function rejectObservation(formData: FormData): Promise<void> {
  const profile = await requireCurrentProfile();
  assertAdmin(profile);
  const candidateId = String(formData.get("observationId") ?? "");
  const reviewNote = String(formData.get("reviewNote") ?? "").trim();
  if (!candidateId || !reviewNote) throw new Error("A rejection note is required.");
  const supabase = createServiceClient();
  const { error } = await supabase
    .from("competitor_offering_candidates")
    .update({ review_status: "rejected", review_note: reviewNote, reviewed_by: profile.id, reviewed_at: new Date().toISOString() })
    .eq("id", candidateId)
    .eq("review_status", "pending");
  if (error) throw new Error(error.message);
  revalidatePath("/admin/market-data");
  revalidatePath("/");
}

export async function mapPublishedOfferings(formData: FormData): Promise<void> {
  const profile = await requireCurrentProfile();
  assertAdmin(profile);

  const rawNameKey = String(formData.get("rawNameKey") ?? "").trim();
  const serviceCatalogId = String(formData.get("serviceCatalogId") ?? "").trim();
  const offeringIds = Array.from(new Set(formData.getAll("offeringIds").map(String).filter(Boolean)));
  const candidateIds = Array.from(new Set(formData.getAll("candidateIds").map(String).filter(Boolean)));
  if (!rawNameKey || !serviceCatalogId) {
    throw new Error("A published service group and catalog service are required.");
  }
  if (!offeringIds.length && !candidateIds.length) {
    throw new Error("At least one published offering or pending candidate is required.");
  }

  const supabase = createServiceClient();
  const [offeringResult, candidateResult] = await Promise.all([
    offeringIds.length
      ? supabase
          .from("competitor_offerings")
          .select("id, offering_type, display_name, service_catalog_id")
          .in("id", offeringIds)
      : Promise.resolve({ data: [], error: null }),
    candidateIds.length
      ? supabase
          .from("competitor_offering_candidates")
          .select("id, offering_type, display_name, service_catalog_id, review_status")
          .in("id", candidateIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (offeringResult.error || candidateResult.error) {
    throw new Error(offeringResult.error?.message ?? candidateResult.error?.message);
  }

  const offerings = offeringResult.data ?? [];
  const candidates = candidateResult.data ?? [];
  const validOfferings =
    offerings.length === offeringIds.length &&
    offerings.every(
      (row) =>
        row.offering_type === "service" &&
        row.service_catalog_id === null &&
        normalizeMarketOfferingName(row.display_name) === rawNameKey,
    );
  const validCandidates =
    candidates.length === candidateIds.length &&
    candidates.every(
      (row) =>
        row.offering_type === "service" &&
        row.service_catalog_id === null &&
        row.review_status === "pending" &&
        normalizeMarketOfferingName(row.display_name) === rawNameKey,
    );
  if (!validOfferings || !validCandidates) {
    throw new Error("Published service selection changed or does not match the requested group.");
  }

  const { error } = await supabase.rpc("map_competitor_service_alias", {
    p_raw_name_key: rawNameKey,
    p_service_catalog_id: serviceCatalogId,
    p_reviewer_id: profile.id,
    p_offering_ids: offeringIds,
    p_candidate_ids: candidateIds,
  });
  if (error) throw new Error(error.message);

  revalidatePath("/admin/market-data");
  revalidatePath("/");
}

export async function applyAutomaticMarketMappings(): Promise<void> {
  const profile = await requireCurrentProfile();
  assertAdmin(profile);
  const supabase = createServiceClient();
  await applyAutomaticMarketMappingsWithClient(supabase);
  revalidatePath("/admin/market-data");
  revalidatePath("/");
}
