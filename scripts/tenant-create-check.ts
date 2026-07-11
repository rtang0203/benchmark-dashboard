import { config } from "dotenv";
config({ path: ".env.local" });

import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";
import { createTenant } from "../lib/admin/tenants";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY.");
const supabase = createClient(url, key, { auth: { persistSession: false } });

async function main() {
  const slug = `tenant-check-${randomUUID().slice(0, 8)}`;
  let tenantId: string | undefined;
  try {
    const tenant = await createTenant({ name: "Tenant Provisioning Check", slug, tier: "freedom", locationName: "Main Clinic", locationAddress: "123 Main Street, Dallas, TX 75201", competitorSearchRadiusMiles: 12, metro: "Dallas-Fort Worth" });
    tenantId = tenant.id;

    const [secret, summary, location] = await Promise.all([
      supabase.from("tenant_secrets").select("patient_salt").eq("tenant_id", tenant.id).single<{ patient_salt: string }>(),
      supabase.from("monthly_summaries").select("mtd_revenue, active_patients, data_current_through").eq("tenant_id", tenant.id).single<{ mtd_revenue: number | string; active_patients: number; data_current_through: string }>(),
      supabase.from("locations").select("name, address, metro, is_primary, competitor_search_radius_miles").eq("tenant_id", tenant.id).single<{ name: string; address: string; metro: string; is_primary: boolean; competitor_search_radius_miles: number }>(),
    ]);
    if (secret.error || !secret.data?.patient_salt) throw new Error(secret.error?.message ?? "Tenant hash salt missing.");
    if (summary.error || !summary.data) throw new Error(summary.error?.message ?? "Initial dashboard summary missing.");
    if (Number(summary.data.mtd_revenue) !== 0 || summary.data.active_patients !== 0) throw new Error("Initial dashboard summary is not empty.");
    if (location.error || !location.data) throw new Error(location.error?.message ?? "Primary market location missing.");
    if (location.data.name !== "Main Clinic" || location.data.address !== "123 Main Street, Dallas, TX 75201" || location.data.metro !== "Dallas-Fort Worth" || !location.data.is_primary || location.data.competitor_search_radius_miles !== 12) {
      throw new Error("Primary market location did not match the requested configuration.");
    }

    let duplicateRejected = false;
    try {
      await createTenant({ name: "Duplicate Slug", slug, tier: "freedom", locationName: "Second Clinic", locationAddress: "456 Main Street, Dallas, TX 75201", competitorSearchRadiusMiles: 10, metro: "Dallas-Fort Worth" });
    } catch (error) {
      duplicateRejected = error instanceof Error && error.message === "That slug is already in use.";
    }
    if (!duplicateRejected) throw new Error("Duplicate slug was not rejected.");

    let invalidRadiusRejected = false;
    try {
      await createTenant({ name: "Invalid Radius", slug: `invalid-radius-${randomUUID().slice(0, 8)}`, tier: "freedom", locationName: "Main Clinic", locationAddress: "123 Main Street, Dallas, TX 75201", competitorSearchRadiusMiles: 0, metro: "Dallas-Fort Worth" });
    } catch (error) {
      invalidRadiusRejected = error instanceof Error && error.message === "Competitor search radius must be a whole number from 1 to 50 miles.";
    }
    if (!invalidRadiusRejected) throw new Error("Invalid competitor radius was not rejected.");

    console.log("tenant-create-check passed");
  } finally {
    if (tenantId) await supabase.from("tenants").delete().eq("id", tenantId);
  }
}

main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exit(1); });
