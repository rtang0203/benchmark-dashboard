"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assertAdmin, requireCurrentProfile } from "@/lib/data";
import { createTenant } from "@/lib/admin/tenants";

export async function createTenantAction(formData: FormData): Promise<void> {
  const profile = await requireCurrentProfile();
  assertAdmin(profile);

  const tenant = await createTenant({
    name: String(formData.get("name") ?? ""),
    slug: String(formData.get("slug") ?? ""),
    tier: String(formData.get("tier") ?? "freedom"),
    locationName: String(formData.get("locationName") ?? ""),
    locationAddress: String(formData.get("locationAddress") ?? ""),
    competitorSearchRadiusMiles: String(formData.get("competitorSearchRadiusMiles") ?? ""),
    metro: String(formData.get("metro") ?? ""),
  });

  revalidatePath("/");
  revalidatePath("/data");
  revalidatePath("/admin/tenants");
  redirect(`/data?tenant=${tenant.slug}`);
}
