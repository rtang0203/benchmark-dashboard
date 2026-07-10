import { config } from "dotenv";
config({ path: ".env.local" });

import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";
import { mockData, tenants } from "./mock-tenants";

type SeedTenantData = {
  kpis: { dataCurrentThrough: string; weekRevenue: number; weekRevenueDeltaPct: number; mtdRevenue: number; activePatients: number };
  revenueByWeek: Array<{ revenue: number }>;
  newPatientsByWeek: Array<{ count: number }>;
  newPatients: { newPatients: number; returningPatients: number; newRevenue: number; returningRevenue: number };
  appointments: { totalBooked: number; completed: number; noShow: number; cancelled: number; rebooked: number; avgTicket: number };
  memberships: { activeMembers: number; mrr: number };
  retention: { cohortSize: number; returned: number };
  services: Array<{ category: string; revenue: number }>;
  equipment: Array<{ name: string; monthlyPayment: number; payoffBalance: number; utilizationPct: number; revenueGenerated: number; netContribution: number }>;
  staff: Array<{ name: string; role: string; revenueProduced: number; baseComp: number; incentive: number; flagged?: boolean }>;
  recommendations: Array<{ title: string; detail: string; category: string; impactPerMonth: number }>;
};

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;

if (!supabaseUrl || !secretKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY.");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, secretKey, {
  auth: { persistSession: false },
});

function failIfError(error: { message: string } | null, context: string) {
  if (error) {
    throw new Error(`${context}: ${error.message}`);
  }
}

const primaryLocationMetros: Record<string, string> = {
  lumiere: "Chicago, IL",
  glow: "Milwaukee, WI",
  radiance: "Minneapolis, MN",
};

async function seedPrimaryLocation(tenantId: string, slug: string, name: string) {
  const metro = primaryLocationMetros[slug];
  if (!metro) throw new Error(`Missing primary location metro for ${slug}.`);

  const existing = await supabase
    .from("locations")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("is_primary", true)
    .maybeSingle();
  failIfError(existing.error, `read primary location ${slug}`);

  const location = {
    tenant_id: tenantId,
    name: `${name} Primary Location`,
    address: metro,
    metro,
    is_primary: true,
  };
  const result = existing.data
    ? await supabase.from("locations").update(location).eq("id", existing.data.id)
    : await supabase.from("locations").insert(location);
  failIfError(result.error, `seed primary location ${slug}`);
}

async function seedTenant(slug: string, name: string, tier: string) {
  const tenantData = mockData[slug] as SeedTenantData | undefined;
  if (!tenantData) {
    throw new Error(`No mock data found for tenant ${slug}.`);
  }

  const tenantResult = await supabase
    .from("tenants")
    .upsert({ slug, name, tier }, { onConflict: "slug" })
    .select("id")
    .single();
  failIfError(tenantResult.error, `upsert tenant ${slug}`);
  if (!tenantResult.data) {
    throw new Error(`No tenant id returned for ${slug}.`);
  }

  const tenantId = tenantResult.data.id as string;
  await seedPrimaryLocation(tenantId, slug, name);

  const secretResult = await supabase
    .from("tenant_secrets")
    .select("id")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  failIfError(secretResult.error, `read tenant secret ${slug}`);
  if (!secretResult.data) {
    const insertSecret = await supabase
      .from("tenant_secrets")
      .insert({ tenant_id: tenantId, patient_salt: randomUUID() });
    failIfError(insertSecret.error, `insert tenant secret ${slug}`);
  }
  const period = `${tenantData.kpis.dataCurrentThrough.slice(0, 7)}-01`;

  const summaryResult = await supabase.from("monthly_summaries").upsert(
    {
      tenant_id: tenantId,
      period,
      week_revenue: tenantData.kpis.weekRevenue,
      week_revenue_delta_pct: tenantData.kpis.weekRevenueDeltaPct,
      mtd_revenue: tenantData.kpis.mtdRevenue,
      active_patients: tenantData.kpis.activePatients,
      data_current_through: tenantData.kpis.dataCurrentThrough,
      new_patients: tenantData.newPatients.newPatients,
      returning_patients: tenantData.newPatients.returningPatients,
      new_revenue: tenantData.newPatients.newRevenue,
      returning_revenue: tenantData.newPatients.returningRevenue,
      total_booked: tenantData.appointments.totalBooked,
      completed: tenantData.appointments.completed,
      no_show: tenantData.appointments.noShow,
      cancelled: tenantData.appointments.cancelled,
      rebooked: tenantData.appointments.rebooked,
      avg_ticket: tenantData.appointments.avgTicket,
      active_members: tenantData.memberships.activeMembers,
      mrr: tenantData.memberships.mrr,
      retention_cohort_size: tenantData.retention.cohortSize,
      retention_returned: tenantData.retention.returned,
    },
    { onConflict: "tenant_id,period" }
  );
  failIfError(summaryResult.error, `upsert monthly summary ${slug}`);

  const currentThrough = new Date(`${tenantData.kpis.dataCurrentThrough}T00:00:00Z`);
  const weeklyRows = tenantData.revenueByWeek.map((point, index) => {
    const weekStart = new Date(currentThrough);
    weekStart.setUTCDate(currentThrough.getUTCDate() - 6 - (11 - index) * 7);
    return {
      tenant_id: tenantId,
      week_start: weekStart.toISOString().slice(0, 10),
      revenue: point.revenue,
      new_patients: tenantData.newPatientsByWeek[index].count,
    };
  });
  const weeklyResult = await supabase
    .from("weekly_metrics")
    .upsert(weeklyRows, { onConflict: "tenant_id,week_start" });
  failIfError(weeklyResult.error, `upsert weekly metrics ${slug}`);

  const serviceResult = await supabase.from("service_revenue").upsert(
    tenantData.services.map((row) => ({
      tenant_id: tenantId,
      period,
      category: row.category,
      revenue: row.revenue,
    })),
    { onConflict: "tenant_id,period,category" }
  );
  failIfError(serviceResult.error, `upsert services ${slug}`);

  const equipmentResult = await supabase.from("equipment_metrics").upsert(
    tenantData.equipment.map((row) => ({
      tenant_id: tenantId,
      period,
      name: row.name,
      monthly_payment: row.monthlyPayment,
      payoff_balance: row.payoffBalance,
      utilization_pct: row.utilizationPct,
      revenue_generated: row.revenueGenerated,
      net_contribution: row.netContribution,
    })),
    { onConflict: "tenant_id,period,name" }
  );
  failIfError(equipmentResult.error, `upsert equipment ${slug}`);

  const staffResult = await supabase.from("staff_metrics").upsert(
    tenantData.staff.map((row) => ({
      tenant_id: tenantId,
      period,
      name: row.name,
      role: row.role,
      revenue_produced: row.revenueProduced,
      base_comp: row.baseComp,
      incentive: row.incentive,
      flagged: row.flagged ?? false,
    })),
    { onConflict: "tenant_id,period,name" }
  );
  failIfError(staffResult.error, `upsert staff ${slug}`);

  const deleteRecommendations = await supabase.from("recommendations").delete().eq("tenant_id", tenantId);
  failIfError(deleteRecommendations.error, `delete recommendations ${slug}`);

  const publishedAt = new Date().toISOString();
  const recommendationResult = await supabase.from("recommendations").insert(
    tenantData.recommendations.map((row) => ({
      tenant_id: tenantId,
      title: row.title,
      detail: row.detail,
      category: row.category,
      impact_per_month: row.impactPerMonth,
      impact_note: null,
      effort: "med",
      status: "new",
      published_at: publishedAt,
    }))
  );
  failIfError(recommendationResult.error, `insert recommendations ${slug}`);

  console.log(`Seeded ${name} (${slug}).`);
}

async function main() {
  try {
    await Promise.all(tenants.map((tenant) => seedTenant(tenant.slug, tenant.name, tenant.tier)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
