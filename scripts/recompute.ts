// WARNING: only run against tenants with real event data.

import { config } from "dotenv";
config({ path: ".env.local" });

import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY.");

const slug = process.argv[2];
if (!slug) {
  console.error("Usage: npm run recompute -- <tenant-slug>");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

async function main() {
  const tenant = await supabase.from("tenants").select("id").eq("slug", slug).single<{ id: string }>();
  if (tenant.error || !tenant.data) {
    console.error(`Tenant "${slug}" not found.`);
    process.exit(1);
  }
  const tenantId = tenant.data.id;
  console.log(`Recomputing rollups for "${slug}" (${tenantId})...`);

  const rpc = await supabase.rpc("recompute_rollups", { p_tenant_id: tenantId });
  if (rpc.error) throw new Error(rpc.error.message);

  const tables = [
    "service_revenue",
    "patient_cohorts",
    "lapsed_patients",
    "cancellation_patterns",
    "booking_forecast",
    "schedule_insights",
    "membership_plan_summary",
    "staff_sales",
  ];

  for (const table of tables) {
    const { count, error } = await supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId);
    console.log(`  ${table}: ${error ? `ERROR ${error.message}` : count}`);
  }
  console.log("Done.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
