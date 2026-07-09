import { config } from "dotenv";
config({ path: ".env.local" });

import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY.");
const supabase = createClient(url, key, { auth: { persistSession: false } });

function assertEqual(actual: unknown, expected: unknown, label: string) {
  if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`);
}

async function main() {
  const slug = "rollup-fixture";
  await supabase.from("tenants").delete().eq("slug", slug);
  const tenant = await supabase.from("tenants").insert({ slug, name: "Rollup Fixture", tier: "clarity" }).select("id").single<{ id: string }>();
  if (tenant.error || !tenant.data) throw new Error(tenant.error?.message ?? "tenant insert failed");
  const tenantId = tenant.data.id;
  try {
    await supabase.from("tenant_secrets").insert({ tenant_id: tenantId, patient_salt: randomUUID() });
    const patients = await supabase.from("patients").insert([
      { tenant_id: tenantId, external_hash: "p1", first_seen: "2026-07-06" },
      { tenant_id: tenantId, external_hash: "p2", first_seen: "2026-07-07" },
      { tenant_id: tenantId, external_hash: "p3", first_seen: "2026-07-08" },
      { tenant_id: tenantId, external_hash: "p4", first_seen: "2026-07-09" },
    ]).select("id, external_hash");
    if (patients.error || !patients.data) throw new Error(patients.error?.message ?? "patients insert failed");
    const ids = Object.fromEntries(patients.data.map((p) => [p.external_hash, p.id]));
    const catalog = await supabase.from("service_catalog").select("id, category").in("category", ["tox", "skin"]);
    if (catalog.error || !catalog.data) throw new Error(catalog.error?.message ?? "catalog read failed");
    const tox = catalog.data.find((row) => row.category === "tox")!.id;
    const skin = catalog.data.find((row) => row.category === "skin")!.id;
    await supabase.from("appointments").insert([
      { tenant_id: tenantId, patient_id: ids.p1, external_id: "a1", scheduled_at: "2026-07-06T10:00:00Z", status: "completed" },
      { tenant_id: tenantId, patient_id: ids.p2, external_id: "a2", scheduled_at: "2026-07-07T10:00:00Z", status: "completed" },
      { tenant_id: tenantId, patient_id: ids.p3, external_id: "a3", scheduled_at: "2026-07-08T10:00:00Z", status: "no_show" },
      { tenant_id: tenantId, patient_id: ids.p4, external_id: "a4", scheduled_at: "2026-07-09T10:00:00Z", status: "cancelled" },
    ]).throwOnError();
    await supabase.from("transaction_lines").insert([
      { tenant_id: tenantId, patient_id: ids.p1, external_id: "l1", occurred_at: "2026-07-06T11:00:00Z", raw_service_name: "Botox", service_catalog_id: tox, gross_amount: 700, net_amount: 700 },
      { tenant_id: tenantId, patient_id: ids.p2, external_id: "l2", occurred_at: "2026-07-07T11:00:00Z", raw_service_name: "Facial", service_catalog_id: skin, gross_amount: 300, net_amount: 300 },
    ]).throwOnError();
    await supabase.from("memberships").insert({ tenant_id: tenantId, patient_id: ids.p1, plan_name: "VIP", mrr_amount: 199, started_at: "2026-07-01", status: "active" }).throwOnError();
    const rpc = await supabase.rpc("recompute_rollups", { p_tenant_id: tenantId });
    if (rpc.error) throw new Error(rpc.error.message);
    const summary = await supabase.from("monthly_summaries").select("*").eq("tenant_id", tenantId).single();
    if (summary.error || !summary.data) throw new Error(summary.error?.message ?? "summary missing");
    assertEqual(Number(summary.data.mtd_revenue), 1000, "month net revenue");
    assertEqual(summary.data.completed, 2, "completed");
    assertEqual(summary.data.no_show, 1, "no_show");
    assertEqual(summary.data.cancelled, 1, "cancelled");
    assertEqual(Number(summary.data.avg_ticket), 500, "avg_ticket");
    assertEqual(summary.data.active_members, 1, "active_members");
    assertEqual(Number(summary.data.mrr), 199, "mrr");
    assertEqual(Number(summary.data.week_revenue), 1000, "week revenue");
    const services = await supabase.from("service_revenue").select("category, revenue").eq("tenant_id", tenantId);
    if (services.error || !services.data) throw new Error(services.error?.message ?? "service revenue missing");
    const serviceMap = Object.fromEntries(services.data.map((row) => [row.category, Number(row.revenue)]));
    assertEqual(serviceMap.tox, 700, "tox revenue");
    assertEqual(serviceMap.skin, 300, "skin revenue");
    console.log("recompute-check passed");
  } finally {
    await supabase.from("tenants").delete().eq("id", tenantId);
  }
}

main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exit(1); });
