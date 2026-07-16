"use server";

import { revalidatePath } from "next/cache";
import { assertAdmin, requireCurrentProfile } from "@/lib/data";
import { createServiceClient } from "@/lib/supabase/service";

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
    const rawNameKey = candidate.display_name.normalize("NFKC").toLowerCase().replace(/&/g, " and ").replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim();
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
