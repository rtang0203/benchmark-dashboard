"use server";

import { revalidatePath } from "next/cache";
import { assertTenantAccess, requireCurrentProfile } from "@/lib/data";
import { createServiceClient } from "@/lib/supabase/service";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_ERROR } from "@/lib/uploadLimits";

export async function setExitIntent(formData: FormData): Promise<void> {
  const profile = await requireCurrentProfile();
  const tenantId = String(formData.get("tenantId") ?? "");
  const intent = String(formData.get("intent") ?? "");
  assertTenantAccess(profile, tenantId);
  if (!["no", "maybe_3_5yr", "yes_24mo"].includes(intent)) throw new Error("Choose an exit intent.");
  const supabase = createServiceClient();
  const { error } = await supabase.from("exit_intents").insert({ tenant_id: tenantId, set_by: profile.id, intent });
  if (error) throw new Error(error.message);
  revalidatePath("/");
  revalidatePath("/admin/requests");
}

export async function createMoneyFinderAttribution(formData: FormData): Promise<void> {
  const profile = await requireCurrentProfile();
  const tenantId = String(formData.get("tenantId") ?? "");
  assertTenantAccess(profile, tenantId);
  const supabase = createServiceClient();
  const { error } = await supabase.from("attributions").insert({ tenant_id: tenantId, source_kind: "fix_it", source_ref: "money_finder:no_show_rebooking" });
  if (error) throw new Error(error.message);
  revalidatePath("/");
}

export async function createServiceRequest(formData: FormData): Promise<void> {
  const profile = await requireCurrentProfile();
  const tenantId = String(formData.get("tenantId") ?? "");
  const serviceKey = String(formData.get("serviceKey") ?? "");
  const note = String(formData.get("note") ?? "").trim() || null;
  assertTenantAccess(profile, tenantId);
  const file = formData.get("attachment");
  if (file instanceof File && file.size > MAX_UPLOAD_BYTES) throw new Error(MAX_UPLOAD_ERROR);

  const supabase = createServiceClient();
  const { data: tenant, error: tenantError } = await supabase.from("tenants").select("name").eq("id", tenantId).single<{ name: string }>();
  if (tenantError || !tenant) throw new Error(tenantError?.message ?? "Tenant not found.");
  const { data: summary } = await supabase
    .from("monthly_summaries")
    .select("week_revenue, mtd_revenue, no_show, cancelled, total_booked, completed, rebooked, data_current_through")
    .eq("tenant_id", tenantId)
    .order("period", { ascending: false })
    .limit(1)
    .maybeSingle<{ week_revenue: number | string; mtd_revenue: number | string; no_show: number; cancelled: number; total_booked: number; completed: number; rebooked: number; data_current_through: string }>();

  const totalBooked = summary?.total_booked ?? 0;
  const completed = summary?.completed ?? 0;
  const context: Record<string, unknown> = {
    tenantId,
    tenantName: tenant.name,
    weekRevenue: Number(summary?.week_revenue ?? 0),
    mtdRevenue: Number(summary?.mtd_revenue ?? 0),
    noShowRate: totalBooked ? (((summary?.no_show ?? 0) + (summary?.cancelled ?? 0)) / totalBooked) * 100 : 0,
    rebookingRate: completed ? ((summary?.rebooked ?? 0) / completed) * 100 : 0,
    dataCurrentThrough: summary?.data_current_through ?? null,
    selectedServiceKey: serviceKey,
  };

  const inserted = await supabase.from("service_requests").insert({ tenant_id: tenantId, requested_by: profile.id, service_key: serviceKey, context, note, status: "new" }).select("id").single<{ id: string }>();
  if (inserted.error || !inserted.data) throw new Error(inserted.error?.message ?? "Request failed.");

  if (file instanceof File && file.size > 0) {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${tenantId}/${inserted.data.id}/${safeName}`;
    const upload = await supabase.storage.from("service-request-attachments").upload(path, await file.arrayBuffer(), { upsert: true, contentType: file.type || "application/octet-stream" });
    if (upload.error) throw new Error(upload.error.message);
    const update = await supabase.from("service_requests").update({ context: { ...context, attachmentPath: path } }).eq("id", inserted.data.id);
    if (update.error) throw new Error(update.error.message);
  }

  revalidatePath("/");
  revalidatePath("/admin/requests");
}
