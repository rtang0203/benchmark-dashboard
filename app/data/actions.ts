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

export async function mapServiceAlias(formData: FormData): Promise<void> {
  const profile = await requireCurrentProfile();
  const tenantId = String(formData.get("tenantId") ?? "");
  const rawName = String(formData.get("rawName") ?? "").trim();
  const serviceCatalogId = String(formData.get("serviceCatalogId") ?? "");
  assertOwnerOrAdmin(profile, tenantId);
  if (!rawName || !serviceCatalogId) throw new Error("Choose a service mapping.");

  const supabase = createServiceClient();
  const alias = await supabase.from("service_aliases").upsert({ tenant_id: tenantId, raw_name: rawName, service_catalog_id: serviceCatalogId }, { onConflict: "tenant_id,raw_name" });
  if (alias.error) throw new Error(alias.error.message);
  const lines = await supabase.from("transaction_lines").update({ service_catalog_id: serviceCatalogId }).eq("tenant_id", tenantId).eq("raw_service_name", rawName);
  if (lines.error) throw new Error(lines.error.message);
  const recompute = await supabase.rpc("recompute_rollups", { p_tenant_id: tenantId });
  if (recompute.error) throw new Error(recompute.error.message);
  revalidatePath("/");
  revalidatePath("/data");
}
