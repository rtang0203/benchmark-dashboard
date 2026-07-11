"use server";

import { revalidatePath } from "next/cache";
import { assertAdmin, requireCurrentProfile } from "@/lib/data";
import { createServiceClient } from "@/lib/supabase/service";

export async function approveObservation(formData: FormData): Promise<void> {
  const profile = await requireCurrentProfile();
  assertAdmin(profile);
  const observationId = String(formData.get("observationId") ?? "");
  const serviceCatalogId = String(formData.get("serviceCatalogId") ?? "") || null;
  if (!observationId) throw new Error("Observation is required.");
  const supabase = createServiceClient();
  const { data: observation, error: readError } = await supabase
    .from("competitor_offering_observations")
    .select("display_name")
    .eq("id", observationId)
    .single();
  if (readError || !observation) throw new Error(readError?.message ?? "Observation not found.");
  if (serviceCatalogId) {
    const rawNameKey = observation.display_name.normalize("NFKC").toLowerCase().replace(/&/g, " and ").replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim();
    const { error } = await supabase
      .from("competitor_service_aliases")
      .upsert({ raw_name_key: rawNameKey, service_catalog_id: serviceCatalogId, reviewed_by: profile.id });
    if (error) throw new Error(error.message);
    const { error: updateError } = await supabase
      .from("competitor_offering_observations")
      .update({ service_catalog_id: serviceCatalogId })
      .eq("id", observationId);
    if (updateError) throw new Error(updateError.message);
  }
  const { error } = await supabase.rpc("publish_competitor_observation", {
    p_observation_id: observationId,
    p_reviewer_id: profile.id,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/admin/market-data");
  revalidatePath("/");
}

export async function rejectObservation(formData: FormData): Promise<void> {
  const profile = await requireCurrentProfile();
  assertAdmin(profile);
  const observationId = String(formData.get("observationId") ?? "");
  const reviewNote = String(formData.get("reviewNote") ?? "").trim();
  if (!observationId || !reviewNote) throw new Error("A rejection note is required.");
  const supabase = createServiceClient();
  const { error } = await supabase
    .from("competitor_offering_observations")
    .update({ publication_status: "rejected", review_note: reviewNote, reviewed_by: profile.id, reviewed_at: new Date().toISOString() })
    .eq("id", observationId)
    .eq("publication_status", "pending");
  if (error) throw new Error(error.message);
  revalidatePath("/admin/market-data");
  revalidatePath("/");
}
