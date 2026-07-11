import { randomUUID } from "crypto";
import type { Tier } from "@/lib/tiers";
import { createServiceClient } from "@/lib/supabase/service";

const VALID_TIERS: Record<Tier, true> = {
  freedom: true,
  voice: true,
  clarity: true,
  growth: true,
};

export type CreateTenantInput = {
  name: string;
  slug: string;
  tier: string;
  locationName: string;
  locationAddress: string;
  competitorSearchRadiusMiles: string | number;
  metro: string;
};

export type CreatedTenant = {
  id: string;
  slug: string;
};

function isTier(value: string): value is Tier {
  return value in VALID_TIERS;
}

/** Creates an import-ready tenant with its primary market location, hash salt, and empty dashboard summary. */
export async function createTenant(input: CreateTenantInput): Promise<CreatedTenant> {
  const name = input.name.trim().replace(/\s+/g, " ");
  const slug = input.slug.trim().toLowerCase();
  const locationName = input.locationName.trim().replace(/\s+/g, " ");
  const locationAddress = input.locationAddress.trim().replace(/\s+/g, " ");
  const competitorSearchRadiusMiles = Number(input.competitorSearchRadiusMiles);
  const metro = input.metro.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 120) {
    throw new Error("Practice name must be between 2 and 120 characters.");
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new Error("Slug must use lowercase letters, numbers, and single hyphens only.");
  }
  if (locationName.length < 2 || locationName.length > 120) {
    throw new Error("Location name must be between 2 and 120 characters.");
  }
  if (locationAddress.length < 5 || locationAddress.length > 240) {
    throw new Error("Enter a complete street address for the primary location.");
  }
  if (metro.length < 2 || metro.length > 120) {
    throw new Error("Metro / market area must be between 2 and 120 characters.");
  }
  if (!Number.isInteger(competitorSearchRadiusMiles) || competitorSearchRadiusMiles < 1 || competitorSearchRadiusMiles > 50) {
    throw new Error("Competitor search radius must be a whole number from 1 to 50 miles.");
  }
  if (!isTier(input.tier)) {
    throw new Error("Choose a valid tier.");
  }

  const supabase = createServiceClient();
  const tenant = await supabase
    .from("tenants")
    .insert({ name, slug, tier: input.tier })
    .select("id, slug")
    .single<{ id: string; slug: string }>();
  if (tenant.error || !tenant.data) {
    if (tenant.error?.code === "23505") throw new Error("That slug is already in use.");
    throw new Error(tenant.error?.message ?? "Could not create practice.");
  }

  try {
    const today = new Date().toISOString().slice(0, 10);
    const monthStart = `${today.slice(0, 7)}-01`;
    const secret = await supabase.from("tenant_secrets").insert({ tenant_id: tenant.data.id, patient_salt: randomUUID() });
    if (secret.error) throw new Error(secret.error.message);

    const location = await supabase.from("locations").insert({
      tenant_id: tenant.data.id,
      name: locationName,
      address: locationAddress,
      metro,
      is_primary: true,
      competitor_search_radius_miles: competitorSearchRadiusMiles,
    });
    if (location.error) throw new Error(location.error.message);

    const summary = await supabase.from("monthly_summaries").insert({
      tenant_id: tenant.data.id,
      period: monthStart,
      week_revenue: 0,
      week_revenue_delta_pct: 0,
      mtd_revenue: 0,
      active_patients: 0,
      data_current_through: today,
      new_patients: 0,
      returning_patients: 0,
      new_revenue: 0,
      returning_revenue: 0,
      total_booked: 0,
      completed: 0,
      no_show: 0,
      cancelled: 0,
      rebooked: 0,
      avg_ticket: 0,
      active_members: 0,
      mrr: 0,
      retention_cohort_size: 0,
      retention_returned: 0,
    });
    if (summary.error) throw new Error(summary.error.message);
  } catch (error) {
    await supabase.from("tenants").delete().eq("id", tenant.data.id);
    throw error;
  }

  return tenant.data;
}
