"use server";

import { revalidatePath } from "next/cache";
import { ingestCsv } from "@/lib/import/ingest";
import type { ColumnMap, CsvTemplateId, ImportRecordType } from "@/lib/import/templates";
import { assertOwnerOrAdmin, requireCurrentProfile } from "@/lib/data";
import { createServiceClient } from "@/lib/supabase/service";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_ERROR } from "@/lib/uploadLimits";

export async function ingestCsvAction(formData: FormData): Promise<void> {
  const profile = await requireCurrentProfile();
  const tenantId = String(formData.get("tenantId") ?? "");
  assertOwnerOrAdmin(profile, tenantId);

  const file = formData.get("file");
  if (!(file instanceof File)) throw new Error("Choose a CSV file.");
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(MAX_UPLOAD_ERROR);

  const templateId = String(formData.get("templateId") ?? "generic") as CsvTemplateId;
  const recordType = String(formData.get("recordType") ?? "appointments") as ImportRecordType;
  const columnMap = JSON.parse(String(formData.get("columnMap") ?? "{}")) as ColumnMap;
  const result = await ingestCsv({ tenantId, operatorId: profile.id, filename: file.name, templateId, recordType, columnMap, csvText: await file.text() });
  if (result.status === "failed") throw new Error(result.error ?? "Import failed.");
  revalidatePath("/");
  revalidatePath("/data");
}

type ServiceAliasMapping = {
  rawName: string;
  serviceCatalogId: string;
};

export async function mapServiceAliases(formData: FormData): Promise<void> {
  const profile = await requireCurrentProfile();
  const tenantId = String(formData.get("tenantId") ?? "");
  assertOwnerOrAdmin(profile, tenantId);

  let submitted: unknown;
  try {
    submitted = JSON.parse(String(formData.get("mappings") ?? "[]"));
  } catch {
    throw new Error("Service mappings must be valid JSON.");
  }
  if (!Array.isArray(submitted)) throw new Error("Service mappings must be a list.");

  const byRawName = new Map<string, ServiceAliasMapping>();
  for (const value of submitted) {
    if (!value || typeof value !== "object") throw new Error("Each service mapping must be an object.");
    const rawName = String((value as ServiceAliasMapping).rawName ?? "").trim();
    const serviceCatalogId = String((value as ServiceAliasMapping).serviceCatalogId ?? "").trim();
    if (!rawName || !serviceCatalogId) throw new Error("Every service mapping needs an item and category.");
    byRawName.set(rawName, { rawName, serviceCatalogId });
  }
  const mappings = [...byRawName.values()];
  if (mappings.length === 0) throw new Error("Choose at least one service mapping.");

  const supabase = createServiceClient();
  const catalogIds = [...new Set(mappings.map((mapping) => mapping.serviceCatalogId))];
  const catalog = await supabase
    .from("service_catalog")
    .select("id")
    .in("id", catalogIds)
    .eq("active", true);
  if (catalog.error) throw new Error(catalog.error.message);
  if ((catalog.data ?? []).length !== catalogIds.length) {
    throw new Error("One or more selected service categories are unavailable.");
  }

  const result = await supabase.rpc("map_service_aliases", {
    p_tenant_id: tenantId,
    p_mappings: mappings.map((mapping) => ({
      raw_name: mapping.rawName,
      service_catalog_id: mapping.serviceCatalogId,
    })),
  });
  if (result.error) throw new Error(result.error.message);
  revalidatePath("/");
  revalidatePath("/data");
}
