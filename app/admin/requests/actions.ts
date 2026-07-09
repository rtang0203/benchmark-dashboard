"use server";

import { revalidatePath } from "next/cache";
import { assertAdmin, requireCurrentProfile } from "@/lib/data";
import { createServiceClient } from "@/lib/supabase/service";

export async function updateServiceRequestStatus(formData: FormData) {
  const profile = await requireCurrentProfile();
  assertAdmin(profile);
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!["new", "in_progress", "closed"].includes(status)) return;
  const supabase = createServiceClient();
  await supabase.from("service_requests").update({ status }).eq("id", id);
  revalidatePath("/admin/requests");
}

export async function createAttachmentSignedUrl(formData: FormData) {
  const profile = await requireCurrentProfile();
  assertAdmin(profile);
  const path = String(formData.get("path") ?? "");
  const supabase = createServiceClient();
  const { data, error } = await supabase.storage.from("service-request-attachments").createSignedUrl(path, 60 * 5);
  if (error || !data) return { ok: false, url: null, message: error?.message ?? "Could not sign URL." };
  return { ok: true, url: data.signedUrl, message: "Signed URL created." };
}
