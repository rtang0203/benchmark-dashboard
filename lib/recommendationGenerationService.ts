import "server-only";

import { callAnthropicRecommendationModel } from "@/lib/anthropicRecommendations";
import {
  assertAdmin,
  getAdminRecommendations,
  getTenantData,
  type AdminRecommendation,
} from "@/lib/data";
import {
  buildRecommendationContext,
  generateRecommendationDrafts,
  type RecommendationModelCall,
} from "@/lib/recommendationGeneration";
import { createServiceClient } from "@/lib/supabase/service";
import type { AppUser, TenantData } from "@/lib/types";

export type GenerateRecommendationsState = {
  status: "idle" | "success" | "error";
  message: string;
};

export type RecommendationInsertRow = {
  tenant_id: string;
  author_id: string;
  title: string;
  detail: string;
  category: "Revenue" | "Retention";
  impact_per_month: number | null;
  impact_note: string;
  effort: "low" | "med" | "high";
  evidence: Array<{ label: string; value: string; period: string }>;
  mapped_action: string;
  status: "draft";
  published_at: null;
  snoozed_until: null;
};

export type RecommendationGenerationDependencies = {
  loadTenantData: (tenantId: string, profile: AppUser) => Promise<TenantData | null>;
  loadAdminRecommendations: (
    tenantId: string,
    profile: AppUser,
  ) => Promise<AdminRecommendation[]>;
  callModel: RecommendationModelCall;
  insertDrafts: (rows: RecommendationInsertRow[]) => Promise<void>;
};

const productionDependencies: RecommendationGenerationDependencies = {
  loadTenantData: getTenantData,
  loadAdminRecommendations: getAdminRecommendations,
  callModel: callAnthropicRecommendationModel,
  async insertDrafts(rows) {
    const { error } = await createServiceClient().from("recommendations").insert(rows);
    if (error) throw new Error(error.message);
  },
};

export async function generateRecommendationsForAdmin(
  profile: AppUser,
  tenantId: string,
  dependencies: RecommendationGenerationDependencies = productionDependencies,
): Promise<GenerateRecommendationsState> {
  assertAdmin(profile);
  if (!tenantId.trim()) {
    return {
      status: "error",
      message: "Select a practice before generating recommendations.",
    };
  }

  try {
    const [tenantData, existingRows] = await Promise.all([
      dependencies.loadTenantData(tenantId, profile),
      dependencies.loadAdminRecommendations(tenantId, profile),
    ]);
    if (!tenantData) {
      return {
        status: "error",
        message: "This practice does not have enough dashboard data to generate recommendations.",
      };
    }

    const context = buildRecommendationContext(tenantData);
    const drafts = await generateRecommendationDrafts(
      context,
      existingRows.map((row) => row.title),
      dependencies.callModel,
    );
    if (drafts.length === 0) {
      return {
        status: "success",
        message: "No supported recommendations were generated from the available data.",
      };
    }

    const rows: RecommendationInsertRow[] = drafts.map((draft) => ({
      tenant_id: tenantId,
      author_id: profile.id,
      title: draft.title,
      detail: draft.detail,
      category: draft.category,
      impact_per_month: draft.impactPerMonth,
      impact_note: draft.impactNote,
      effort: draft.effort,
      evidence: draft.evidence,
      mapped_action: draft.mappedAction,
      status: "draft",
      published_at: null,
      snoozed_until: null,
    }));
    await dependencies.insertDrafts(rows);

    return {
      status: "success",
      message: drafts.length === 1
        ? "1 draft recommendation generated."
        : `${drafts.length} draft recommendations generated.`,
    };
  } catch (error) {
    console.error(error);
    return {
      status: "error",
      message: "Recommendation generation failed. Try again.",
    };
  }
}
