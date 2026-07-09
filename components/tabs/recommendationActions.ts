"use server";

import { revalidatePath } from "next/cache";
import { assertTenantAccess, requireCurrentProfile } from "@/lib/data";
import { createServiceClient } from "@/lib/supabase/service";

async function updateRecommendationStatus(formData: FormData, status: "accepted" | "snoozed" | "dismissed") {
  const profile = await requireCurrentProfile();
  const id = String(formData.get("id") ?? "");
  const supabase = createServiceClient();
  const { data: rec, error } = await supabase.from("recommendations").select("tenant_id, published_at").eq("id", id).single<{ tenant_id: string; published_at: string | null }>();
  if (error || !rec || !rec.published_at) return;
  assertTenantAccess(profile, rec.tenant_id);
  const payload: Record<string, unknown> = { status };
  if (status === "snoozed") {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + 14);
    payload.snoozed_until = date.toISOString().slice(0, 10);
  }
  await supabase.from("recommendations").update(payload).eq("id", id);
  revalidatePath("/");
}

export async function acceptRecommendation(formData: FormData) {
  await updateRecommendationStatus(formData, "accepted");
}

export async function snoozeRecommendation(formData: FormData) {
  await updateRecommendationStatus(formData, "snoozed");
}

export async function dismissRecommendation(formData: FormData) {
  await updateRecommendationStatus(formData, "dismissed");
}
