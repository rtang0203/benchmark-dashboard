import { config } from "dotenv";
config({ path: ".env.local" });

import { createClient } from "@supabase/supabase-js";
import { readFile } from "fs/promises";
import { randomUUID } from "crypto";
import { ingestCsv } from "../lib/import/ingest";
import { templates } from "../lib/import/templates";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY.");
const supabase = createClient(url, key, { auth: { persistSession: false } });

function assertEqual(actual: unknown, expected: unknown, label: string) {
  if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`);
}

async function fixture(path: string) {
  return readFile(path, "utf8");
}

async function main() {
  const slug = "import-fixture";
  await supabase.from("tenants").delete().eq("slug", slug);
  const tenant = await supabase.from("tenants").insert({ slug, name: "Import Fixture", tier: "clarity" }).select("id").single<{ id: string }>();
  if (tenant.error || !tenant.data) throw new Error(tenant.error?.message ?? "tenant insert failed");
  const tenantId = tenant.data.id;
  try {
    await supabase.from("tenant_secrets").insert({ tenant_id: tenantId, patient_salt: randomUUID() });
    const profile = await supabase.from("profiles").select("id").limit(1).single<{ id: string }>();
    if (profile.error || !profile.data) throw new Error("A seeded profile is required for import-fixture-check.");
    const operatorId = profile.data.id;
    const template = templates.boulevard;
    let result = await ingestCsv({ tenantId, operatorId, filename: "boulevard-appointments.csv", templateId: "boulevard", recordType: "appointments", csvText: await fixture("fixtures/import/boulevard-appointments.csv"), columnMap: template.columnMaps.appointments });
    assertEqual(result.status, "complete", "appointments status");
    result = await ingestCsv({ tenantId, operatorId, filename: "boulevard-transactions.csv", templateId: "boulevard", recordType: "transactions", csvText: await fixture("fixtures/import/boulevard-transactions.csv"), columnMap: template.columnMaps.transactions });
    assertEqual(result.status, "complete", "transactions status");
    result = await ingestCsv({ tenantId, operatorId, filename: "boulevard-memberships.csv", templateId: "boulevard", recordType: "memberships", csvText: await fixture("fixtures/import/boulevard-memberships.csv"), columnMap: template.columnMaps.memberships });
    assertEqual(result.status, "complete", "memberships status");
    const summary = await supabase.from("monthly_summaries").select("mtd_revenue, completed, no_show, cancelled, active_members, mrr").eq("tenant_id", tenantId).single();
    if (summary.error || !summary.data) throw new Error(summary.error?.message ?? "summary missing");
    assertEqual(Number(summary.data.mtd_revenue), 1000, "import mtd revenue");
    assertEqual(summary.data.completed, 2, "import completed");
    assertEqual(summary.data.no_show, 1, "import no_show");
    assertEqual(summary.data.cancelled, 1, "import cancelled");
    assertEqual(summary.data.active_members, 1, "import active_members");
    assertEqual(Number(summary.data.mrr), 199, "import mrr");
    const failed = await ingestCsv({ tenantId, operatorId, filename: "boulevard-pii.csv", templateId: "boulevard", recordType: "appointments", csvText: await fixture("fixtures/import/boulevard-pii.csv"), columnMap: { ...template.columnMaps.appointments, patientIdentifier: "patient_name" } });
    assertEqual(failed.status, "failed", "PII status");
    assertEqual(failed.error, "PII column \"patient_name\" cannot be imported. Map a non-PII patient identifier instead.", "PII error");
    const logs = await supabase.from("import_logs").select("id").eq("tenant_id", tenantId);
    if (logs.error || !logs.data || logs.data.length < 4) throw new Error("Expected import logs for all attempts.");
    console.log("import-fixture-check passed");
  } finally {
    await supabase.from("tenants").delete().eq("id", tenantId);
  }
}

main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exit(1); });
