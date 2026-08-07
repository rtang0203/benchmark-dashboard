"use server";

import { revalidatePath } from "next/cache";
import { assertAdmin, requireCurrentProfile } from "@/lib/data";
import { createServiceClient } from "@/lib/supabase/service";
import {
  generateRecommendationsForAdmin,
  type GenerateRecommendationsState as ServiceGenerateRecommendationsState,
} from "@/lib/recommendationGenerationService";

export type GenerateRecommendationsState = ServiceGenerateRecommendationsState;

function parseEvidence(value: string) {
  if (!value.trim()) return null;
  return JSON.parse(value);
}
export async function generateRecommendations(
  previousState: GenerateRecommendationsState,
  formData: FormData,
): Promise<GenerateRecommendationsState> {
  void previousState;
  const profile = await requireCurrentProfile();
  const state = await generateRecommendationsForAdmin(
    profile,
    String(formData.get("tenantId") ?? ""),
  );
  if (state.status === "success") revalidatePath("/admin/recs");
  return state;
}


async function recommendationPayload(formData: FormData, authorId: string) {
  const published = formData.get("published") === "on";
  return {
    tenant_id: String(formData.get("tenantId") ?? ""),
    title: String(formData.get("title") ?? ""),
    detail: String(formData.get("detail") ?? ""),
    category: String(formData.get("category") ?? "Revenue"),
    impact_per_month: formData.get("impactPerMonth") ? Number(formData.get("impactPerMonth")) : null,
    impact_note: String(formData.get("impactNote") ?? "") || null,
    effort: String(formData.get("effort") ?? "med"),
    evidence: parseEvidence(String(formData.get("evidence") ?? "")),
    mapped_action: String(formData.get("mappedAction") ?? "") || null,
    status: String(formData.get("status") ?? "draft"),
    author_id: authorId,
    published_at: published ? new Date().toISOString() : null,
  };
}

export async function createRecommendation(formData: FormData): Promise<void> {
  const profile = await requireCurrentProfile();
  assertAdmin(profile);
  const supabase = createServiceClient();
  const payload = await recommendationPayload(formData, profile.id);
  const { error } = await supabase.from("recommendations").insert(payload);
  if (error) throw new Error(error.message);
  revalidatePath("/admin/recs");
  revalidatePath("/");
}

export async function updateRecommendation(formData: FormData): Promise<void> {
  const profile = await requireCurrentProfile();
  assertAdmin(profile);
  const id = String(formData.get("id") ?? "");
  const supabase = createServiceClient();
  const payload = await recommendationPayload(formData, profile.id);
  const { error } = await supabase.from("recommendations").update(payload).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/admin/recs");
  revalidatePath("/");
}

async function setPublished(formData: FormData, published: boolean) {
  const profile = await requireCurrentProfile();
  assertAdmin(profile);
  const id = String(formData.get("id") ?? "");
  const supabase = createServiceClient();
  const { error } = await supabase.from("recommendations").update({ published_at: published ? new Date().toISOString() : null, status: published ? "new" : "draft" }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/admin/recs");
  revalidatePath("/");
}

export async function publishRecommendation(formData: FormData): Promise<void> { await setPublished(formData, true); }
export async function unpublishRecommendation(formData: FormData): Promise<void> { await setPublished(formData, false); }
