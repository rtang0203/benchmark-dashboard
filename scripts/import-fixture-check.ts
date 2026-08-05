import { config } from "dotenv";
config({ path: ".env.local" });

import { createClient } from "@supabase/supabase-js";
import { readFile } from "fs/promises";
import { randomUUID } from "crypto";
import { ingestCsv } from "../lib/import/ingest";
import { getTenantDataHealth } from "../lib/data";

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
    let result = await ingestCsv({ tenantId, operatorId, filename: "boulevard-appointments.csv", templateId: "boulevard", recordType: "appointments", csvText: await fixture("fixtures/import/boulevard-appointments.csv"), columnMap: {} });
    assertEqual(result.status, "complete", "appointments status");
    assertEqual(result.rowsError, 0, "appointments row errors");

    const misclassifiedAppointmentsCsv = [
      "AppointmentServiceRecord id,Appointment Id,Client Id,Staff Id,Service Id,Start On,Start At,End At,Appointment State",
      "All,,,,,,,,",
      "service-record-1,appointment-1,client-1,provider-1,service-1,2026-07-10,10:00 AM,10:30 AM,booked",
    ].join("\n");
    const misclassified = await ingestCsv({ tenantId, operatorId, filename: "misclassified-appointments.csv", templateId: "boulevard", recordType: "transactions", csvText: misclassifiedAppointmentsCsv, columnMap: {} });
    assertEqual(misclassified.status, "failed", "misclassified appointments status");
    assertEqual(misclassified.error, "This CSV cannot be imported as transactions: required fields are not mapped: occurredAt, netAmount. This CSV appears compatible with appointments. Choose that record type and try again.", "misclassified appointments error");
    const misclassifiedErrors = await supabase.from("import_errors").select("id").eq("import_id", misclassified.importId);
    assertEqual(misclassifiedErrors.data?.length, 0, "misclassified appointments produce no row errors");

    const summaryFilteredInvalidCsv = [
      "Line ID,Sale Date,Line Item Type,Net Amount",
      "All,,,",
      "source-line-3,,Service,25",
    ].join("\n");
    const summaryFilteredInvalid = await ingestCsv({ tenantId, operatorId, filename: "summary-filtered-invalid.csv", templateId: "boulevard", recordType: "transactions", csvText: summaryFilteredInvalidCsv, columnMap: {} });
    assertEqual(summaryFilteredInvalid.rowsError, 1, "summary-filtered invalid row errors");
    const sourceRowError = await supabase.from("import_errors").select("row_number").eq("import_id", summaryFilteredInvalid.importId).single<{ row_number: number }>();
    if (sourceRowError.error || !sourceRowError.data) throw new Error("Summary-filtered source row error missing.");
    assertEqual(sourceRowError.data.row_number, 3, "summary-filtered original row number");
    result = await ingestCsv({ tenantId, operatorId, filename: "boulevard-transactions.csv", templateId: "boulevard", recordType: "transactions", csvText: await fixture("fixtures/import/boulevard-transactions.csv"), columnMap: {} });
    assertEqual(result.status, "complete", "transactions status");
    if (result.rowsError > 0) {
      const errors = await supabase.from("import_errors").select("error").eq("import_id", result.importId);
      throw new Error(`transactions row errors: ${errors.data?.map((row) => row.error).join("; ") ?? "unknown"}`);
    }
    result = await ingestCsv({ tenantId, operatorId, filename: "boulevard-memberships.csv", templateId: "boulevard", recordType: "memberships", csvText: await fixture("fixtures/import/boulevard-memberships.csv"), columnMap: {} });
    assertEqual(result.status, "complete", "memberships status");
    if (result.rowsError > 0) {
      const errors = await supabase.from("import_errors").select("error").eq("import_id", result.importId);
      throw new Error(`memberships row errors: ${errors.data?.map((row) => row.error).join("; ") ?? "unknown"}`);
    }
    const summary = await supabase.from("monthly_summaries").select("mtd_revenue, completed, no_show, cancelled, active_members, mrr").eq("tenant_id", tenantId).single();
    if (summary.error || !summary.data) throw new Error(summary.error?.message ?? "summary missing");
    assertEqual(Number(summary.data.mtd_revenue), 1000, "import mtd revenue");
    assertEqual(summary.data.completed, 2, "import completed");
    assertEqual(summary.data.no_show, 1, "import no_show");
    if (summary.data.active_members !== 1) throw new Error(`import active_members: expected 1, got ${summary.data.active_members}; mrr ${summary.data.mrr}; completed ${summary.data.completed}`);
    assertEqual(summary.data.active_members, 1, "import active_members");
    assertEqual(Number(summary.data.mrr), 199, "import mrr");

    const aliasSalesCsv = [
      "Sale id,Sale Date,Client Name,Client Id,Staff Name,Service Name,Gross Sales,Discount Amount,Net Sales",
      "alias-sale-1,2026-07-10,Alias Client,client-id-1,Avery Stone,Botox,100,0,100",
    ].join("\n");
    result = await ingestCsv({ tenantId, operatorId, filename: "alias-sales.csv", templateId: "boulevard", recordType: "transactions", csvText: aliasSalesCsv, columnMap: {} });
    assertEqual(result.status, "complete", "alias sales status");
    assertEqual(result.rowsError, 0, "alias sales row errors");

    const aliasMembershipsCsv = [
      "Memberships membership_plan_name,Memberships membership_id,Membership Status,Date Sold,Client Name",
      "Alias Plan,alias-membership-1,active,2026-07-10,Alias Client",
    ].join("\n");
    result = await ingestCsv({ tenantId, operatorId, filename: "alias-memberships.csv", templateId: "boulevard", recordType: "memberships", csvText: aliasMembershipsCsv, columnMap: {} });
    assertEqual(result.status, "complete", "alias memberships status");
    assertEqual(result.rowsError, 0, "alias memberships row errors");

    const aliasTransaction = await supabase.from("transaction_lines").select("patient_id").eq("tenant_id", tenantId).eq("external_id", "alias-sale-1").single<{ patient_id: string }>();
    const aliasMembership = await supabase.from("memberships").select("patient_id").eq("tenant_id", tenantId).eq("plan_name", "Alias Plan").single<{ patient_id: string }>();
    if (aliasTransaction.error || !aliasTransaction.data || aliasMembership.error || !aliasMembership.data) {
      throw new Error("Alias test rows missing.");
    }
    assertEqual(aliasMembership.data.patient_id, aliasTransaction.data.patient_id, "name aliases client ID");

    const duplicateNameSalesCsv = [
      "Sale id,Sale Date,Client Name,Client Id,Staff Name,Service Name,Gross Sales,Discount Amount,Net Sales",
      "alias-sale-2,2026-07-10,Alias Client,client-id-2,Avery Stone,Botox,100,0,100",
    ].join("\n");
    result = await ingestCsv({ tenantId, operatorId, filename: "duplicate-name-sales.csv", templateId: "boulevard", recordType: "transactions", csvText: duplicateNameSalesCsv, columnMap: {} });
    assertEqual(result.rowsError, 0, "duplicate client name revenue retained");
    const unlinkedDuplicate = await supabase.from("transaction_lines").select("patient_id").eq("tenant_id", tenantId).eq("external_id", "alias-sale-2").single<{ patient_id: string | null }>();
    if (unlinkedDuplicate.error || !unlinkedDuplicate.data) throw new Error("Unlinked duplicate-name sale missing.");
    assertEqual(unlinkedDuplicate.data.patient_id, null, "duplicate client name remains unlinked");

    const ambiguousMembershipsCsv = [
      "Memberships membership_plan_name,Memberships membership_id,Membership Status,Date Sold,Client Name",
      "Ambiguous Plan,ambiguous-membership-1,active,2026-07-10,Alias Client",
    ].join("\n");
    result = await ingestCsv({ tenantId, operatorId, filename: "ambiguous-memberships.csv", templateId: "boulevard", recordType: "memberships", csvText: ambiguousMembershipsCsv, columnMap: {} });
    assertEqual(result.rowsError, 1, "ambiguous membership name rejection");

    const otherRevenueCsv = [
      "Sale id,Sale Date,Sale Type,Line Item Type,Gross Sales,Discount Amount,Net Sales",
      "other-revenue-1,2026-07-10,gift_card_adjustment,Gift Card Adjustment,25,0,25",
    ].join("\n");
    result = await ingestCsv({ tenantId, operatorId, filename: "other-revenue.csv", templateId: "boulevard", recordType: "transactions", csvText: otherRevenueCsv, columnMap: {} });
    assertEqual(result.rowsError, 0, "other revenue row errors");
    const otherRevenue = await supabase.from("transaction_lines").select("patient_id, raw_service_name, net_amount, sale_type, line_item_type").eq("tenant_id", tenantId).eq("external_id", "other-revenue-1").single<{ patient_id: string | null; raw_service_name: string; net_amount: number | string; sale_type: string | null; line_item_type: string | null }>();
    if (otherRevenue.error || !otherRevenue.data) throw new Error("Other revenue transaction missing.");
    assertEqual(otherRevenue.data.patient_id, null, "other revenue is unlinked");
    assertEqual(otherRevenue.data.raw_service_name, "Gift Card Adjustment", "other revenue line type");
    assertEqual(Number(otherRevenue.data.net_amount), 25, "other revenue amount");
    assertEqual(otherRevenue.data.sale_type, "gift_card_adjustment", "other revenue sale type");
    assertEqual(otherRevenue.data.line_item_type, "Gift Card Adjustment", "other revenue item type");

    const genericGratuityCsv = [
      "Line ID,Sale Date,Line Item Type,Net Amount",
      "generic-gratuity-1,2026-07-10,Gratuity,15",
    ].join("\n");
    result = await ingestCsv({ tenantId, operatorId, filename: "generic-gratuity.csv", templateId: "generic", recordType: "transactions", csvText: genericGratuityCsv, columnMap: {} });
    assertEqual(result.rowsError, 0, "generic gratuity row errors");
    const genericGratuity = await supabase.from("transaction_lines").select("raw_service_name").eq("tenant_id", tenantId).eq("external_id", "generic-gratuity-1").single<{ raw_service_name: string }>();
    if (genericGratuity.error || !genericGratuity.data) throw new Error("Generic gratuity transaction missing.");
    assertEqual(genericGratuity.data.raw_service_name, "Gratuity", "generic gratuity line type");

    const genericOtherCsv = [
      "Line ID,Sale Date,Line Item Type,Net Amount",
      "generic-other-1,2026-07-10,,5",
    ].join("\n");
    result = await ingestCsv({ tenantId, operatorId, filename: "generic-other.csv", templateId: "generic", recordType: "transactions", csvText: genericOtherCsv, columnMap: {} });
    assertEqual(result.rowsError, 0, "generic other row errors");
    const genericOther = await supabase.from("transaction_lines").select("raw_service_name").eq("tenant_id", tenantId).eq("external_id", "generic-other-1").single<{ raw_service_name: string }>();
    if (genericOther.error || !genericOther.data) throw new Error("Generic fallback transaction missing.");
    assertEqual(genericOther.data.raw_service_name, "Other", "generic fallback name");

    const invalidRecoveryCsv = [
      "Line ID,Sale Date,Line Item Type,Net Amount",
      "generic-recovery-1,not-a-date,Service,25",
    ].join("\n");
    const failedRecovery = await ingestCsv({ tenantId, operatorId, filename: "generic-recovery-invalid.csv", templateId: "generic", recordType: "transactions", csvText: invalidRecoveryCsv, columnMap: {} });
    assertEqual(failedRecovery.rowsError, 1, "invalid recovery row errors");

    const validRecoveryCsv = [
      "Line ID,Sale Date,Line Item Type,Net Amount",
      "generic-recovery-1,2026-07-10,Service,25",
    ].join("\n");
    result = await ingestCsv({ tenantId, operatorId, filename: "generic-recovery-valid.csv", templateId: "generic", recordType: "transactions", csvText: validRecoveryCsv, columnMap: {} });
    assertEqual(result.rowsError, 0, "valid recovery row errors");
    const recoveredTransaction = await supabase.from("transaction_lines").select("id").eq("tenant_id", tenantId).eq("external_id", "generic-recovery-1").single();
    if (recoveredTransaction.error || !recoveredTransaction.data) throw new Error("Recovered transaction missing.");
    const recoveredError = await supabase.from("import_errors").select("resolved").eq("import_id", failedRecovery.importId).single<{ resolved: boolean }>();
    if (recoveredError.error || !recoveredError.data) throw new Error("Recovered import error missing.");
    assertEqual(recoveredError.data.resolved, true, "recovered import error resolved");

    const toxCatalog = await supabase.from("service_catalog").select("id").eq("category", "tox").limit(1).single<{ id: string }>();
    if (toxCatalog.error || !toxCatalog.data) throw new Error(toxCatalog.error?.message ?? "tox catalog missing");
    const mapping = await supabase.rpc("map_service_aliases", {
      p_tenant_id: tenantId,
      p_mappings: [{ raw_name: "Botox", service_catalog_id: toxCatalog.data.id }],
    });
    if (mapping.error) throw new Error(mapping.error.message);
    const mappedBotox = await supabase.from("transaction_lines").select("service_catalog_id").eq("tenant_id", tenantId).eq("raw_service_name", "Botox");
    if (mappedBotox.error || !mappedBotox.data || mappedBotox.data.length === 0) throw new Error(mappedBotox.error?.message ?? "mapped Botox missing");
    if (mappedBotox.data.some((line) => line.service_catalog_id !== toxCatalog.data.id)) throw new Error("Botox mapping did not update every historical line.");
    const failed = await ingestCsv({ tenantId, operatorId, filename: "boulevard-pii.csv", templateId: "boulevard", recordType: "appointments", csvText: await fixture("fixtures/import/boulevard-pii.csv"), columnMap: { providerName: "patient_name" } });
    assertEqual(failed.status, "failed", "PII status");
    assertEqual(failed.error, "PII column \"patient_name\" cannot be imported. Map a non-PII patient identifier instead.", "PII error");
    const logs = await supabase.from("import_logs").select("id").eq("tenant_id", tenantId);
    if (logs.error || !logs.data || logs.data.length < 4) throw new Error("Expected import logs for all attempts.");
    const resolvedExisting = await supabase.from("import_errors").update({ resolved: true }).in("import_id", logs.data.map((log) => log.id));
    if (resolvedExisting.error) throw new Error(resolvedExisting.error.message);

    const healthFinishedAt = new Date().toISOString();
    const healthLog = await supabase.from("import_logs").insert({
      tenant_id: tenantId,
      filename: "data-health-fixture.csv",
      template: "generic",
      rows_total: 1,
      rows_ok: 0,
      rows_error: 1,
      operator_id: operatorId,
      status: "complete",
      finished_at: healthFinishedAt,
    }).select("id, finished_at").single<{ id: string; finished_at: string }>();
    if (healthLog.error || !healthLog.data) throw new Error(healthLog.error?.message ?? "data health import log missing");
    const healthError = await supabase.from("import_errors").insert({
      import_id: healthLog.data.id,
      row_number: 2,
      raw: { privateFixturePayload: "must not be projected" },
      error: "data health fixture error",
      resolved: false,
    });
    if (healthError.error) throw new Error(healthError.error.message);
    const currentPeriod = `${new Date().toISOString().slice(0, 7)}-01`;
    const unmappedRevenue = await supabase.from("service_revenue").upsert({
      tenant_id: tenantId,
      period: currentPeriod,
      category: "unmapped",
      revenue: 321.45,
      gross: 321.45,
      discount: 0,
    }, { onConflict: "tenant_id,period,category" });
    if (unmappedRevenue.error) throw new Error(unmappedRevenue.error.message);

    const dataHealth = await getTenantDataHealth(supabase, tenantId);
    assertEqual(dataHealth.latestImportFinishedAt, healthLog.data.finished_at, "data health latest import");
    assertEqual(dataHealth.unresolvedImportErrors, 1, "data health unresolved errors");
    assertEqual(dataHealth.unmappedRevenue, 321.45, "data health unmapped revenue");
    assertEqual(
      Object.keys(dataHealth).sort().join(","),
      "latestImportFinishedAt,unmappedRevenue,unresolvedImportErrors",
      "data health projection fields",
    );
    console.log("import-fixture-check passed");
  } finally {
    await supabase.from("tenants").delete().eq("id", tenantId);
  }
}

main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exit(1); });
