import { config } from "dotenv";
config({ path: ".env.local" });

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const secretKey = process.env.SUPABASE_SECRET_KEY;
const adminCredentials = { email: process.env.RLS_ADMIN_EMAIL, password: process.env.RLS_ADMIN_PASSWORD };

if (!supabaseUrl || !publishableKey || !secretKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, or SUPABASE_SECRET_KEY.");
  process.exit(1);
}
if (!adminCredentials.email || !adminCredentials.password) {
  console.error("Missing admin RLS credentials.");
  process.exit(1);
}

const service = createClient(supabaseUrl, secretKey, { auth: { persistSession: false } });

function createPublishableClient() {
  return createClient(supabaseUrl!, publishableKey!, { auth: { persistSession: false } });
}

async function signIn(email: string, password: string) {
  const supabase = createPublishableClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(error?.message ?? `No user returned for ${email}.`);
  return { supabase, userId: data.user.id };
}

let failures = 0;
function check(condition: boolean, label: string) {
  if (condition) console.log(`PASS ${label}`);
  else { failures += 1; console.error(`FAIL ${label}`); }
}

async function profileFor(client: SupabaseClient, userId: string) {
  const { data, error } = await client.from("profiles").select("tenant_id, role").eq("id", userId).single<{ tenant_id: string | null; role: string }>();
  if (error || !data) throw new Error(error?.message ?? "profile missing");
  return data;
}

async function countRows(client: SupabaseClient, table: string, tenantId?: string | null) {
  let query = client.from(table).select("id", { count: "exact", head: true });
  if (tenantId) query = query.eq("tenant_id", tenantId);
  const { count, error } = await query;
  if (error) return { count: 0, error };
  return { count: count ?? 0, error: null };
}

async function deleteFixtures(userIds: string[], tenantIds: string[]) {
  const errors: Error[] = [];
  for (const userId of userIds) {
    const { error } = await service.auth.admin.deleteUser(userId, false);
    if (error) errors.push(new Error(`delete fixture user ${userId}: ${error.message}`));
  }
  for (const tenantId of tenantIds) {
    const { error } = await service.from("tenants").delete().eq("id", tenantId);
    if (error) errors.push(new Error(`delete fixture tenant ${tenantId}: ${error.message}`));
  }
  return errors;
}

async function main() {
  const suffix = randomUUID().slice(0, 8);
  const password = randomUUID();
  const tenantIds: string[] = [];
  const userIds: string[] = [];
  let runError: unknown;

  try {
    const tenants = await service.from("tenants").insert([
      { slug: `rls-check-a-${suffix}`, name: "RLS Check A", tier: "clarity" },
      { slug: `rls-check-b-${suffix}`, name: "RLS Check B", tier: "clarity" },
    ]).select("id");
    if (tenants.error || !tenants.data || tenants.data.length !== 2) throw new Error(tenants.error?.message ?? "Could not create RLS fixture tenants.");
    tenantIds.push(...tenants.data.map((tenant) => tenant.id));

    const ownerAEmail = `owner-a-${suffix}@example.test`;
    const ownerBEmail = `owner-b-${suffix}@example.test`;
    const ownerAUser = await service.auth.admin.createUser({ email: ownerAEmail, password, email_confirm: true });
    if (ownerAUser.error || !ownerAUser.data.user) throw new Error(ownerAUser.error?.message ?? "Could not create owner A.");
    userIds.push(ownerAUser.data.user.id);
    const ownerBUser = await service.auth.admin.createUser({ email: ownerBEmail, password, email_confirm: true });
    if (ownerBUser.error || !ownerBUser.data.user) throw new Error(ownerBUser.error?.message ?? "Could not create owner B.");
    userIds.push(ownerBUser.data.user.id);

    const profiles = await service.from("profiles").insert([
      { id: ownerAUser.data.user.id, full_name: "RLS Owner A", role: "owner", tenant_id: tenantIds[0] },
      { id: ownerBUser.data.user.id, full_name: "RLS Owner B", role: "owner", tenant_id: tenantIds[1] },
    ]);
    if (profiles.error) throw new Error(profiles.error.message);

    const ownerA = await signIn(ownerAEmail, password);
    const ownerB = await signIn(ownerBEmail, password);
    const admin = await signIn(adminCredentials.email!, adminCredentials.password!);
    const profileA = await profileFor(ownerA.supabase, ownerA.userId);
    const profileB = await profileFor(ownerB.supabase, ownerB.userId);
    const profileAdmin = await profileFor(admin.supabase, admin.userId);
    if (!profileA.tenant_id || !profileB.tenant_id) throw new Error("Owner tenants are required.");

    const tenantScopedTables = [
      "monthly_summaries", "weekly_metrics", "service_revenue", "equipment_metrics", "staff_metrics", "recommendations",
      "patients", "appointments", "transaction_lines", "memberships", "providers", "locations", "service_aliases", "import_logs", "service_requests", "exit_intents", "attributions",
      "patient_cohorts", "lapsed_patients", "cancellation_patterns", "booking_forecast", "schedule_insights", "membership_plan_summary", "staff_sales",
    ];

    for (const table of tenantScopedTables) {
      const own = await countRows(ownerA.supabase, table, profileA.tenant_id);
      const other = await countRows(ownerA.supabase, table, profileB.tenant_id);
      check(!own.error, `owner A can query own ${table}`);
      check(!other.error && other.count === 0, `owner A cannot read tenant B ${table}`);
    }

    for (const table of ["patients", "appointments", "transaction_lines"]) {
      const probe = await countRows(ownerA.supabase, table, profileB.tenant_id);
      check(!probe.error && probe.count === 0, `explicit tenant B ${table} probe returns zero`);
    }

    const secretProbe = await ownerA.supabase.from("tenant_secrets").select("id", { count: "exact", head: true });
    check(Boolean(secretProbe.error) || (secretProbe.count ?? 0) === 0, "owner A cannot read tenant_secrets");

    for (const table of ["competitor_crawl_runs", "competitor_offerings", "competitor_events"]) {
      const probe = await ownerA.supabase.from(table).select("id", { count: "exact", head: true });
      check(!probe.error, `owner A can query global ${table}`);
    }
    for (const table of ["competitor_offering_candidates", "competitor_evidence_pages", "competitor_service_aliases"]) {
      const probe = await ownerA.supabase.from(table).select("id", { count: "exact", head: true });
      check(Boolean(probe.error) || (probe.count ?? 0) === 0, `owner A cannot read admin-only ${table}`);
    }
    const pendingWrite = await ownerA.supabase.from("competitor_offering_candidates").insert({
      competitor_id: "00000000-0000-0000-0000-000000000000",
      offering_key: "service:probe:base:none:0",
      offering_type: "service",
      display_name: "probe",
      price_type: "none",
      source_url: "https://example.test",
      evidence_text: "probe",
      source_fingerprint: "rls-probe",
      first_seen_at: new Date().toISOString(),
      last_seen_at: new Date().toISOString(),
    });
    check(Boolean(pendingWrite.error), "authenticated user cannot mutate review candidates");
    const publishProbe = await ownerA.supabase.rpc("publish_competitor_candidate", { p_candidate_id: "00000000-0000-0000-0000-000000000000" });
    check(Boolean(publishProbe.error), "authenticated user cannot execute candidate publisher");

    const writeProbes = [
      ownerA.supabase.from("patients").insert({ tenant_id: profileA.tenant_id, external_hash: "rls-probe" }),
      ownerA.supabase.from("appointments").insert({ tenant_id: profileA.tenant_id, patient_id: "00000000-0000-0000-0000-000000000000", scheduled_at: new Date().toISOString(), status: "booked" }),
      ownerA.supabase.from("transaction_lines").insert({ tenant_id: profileA.tenant_id, occurred_at: new Date().toISOString(), raw_service_name: "probe", gross_amount: 1, net_amount: 1 }),
      ownerA.supabase.from("import_logs").insert({ tenant_id: profileA.tenant_id, filename: "probe.csv", template: "generic", status: "processing" }),
    ];
    const writeResults = await Promise.all(writeProbes);
    writeResults.forEach((result, index) => check(Boolean(result.error), `owner write denial ${index + 1}`));

    const adminTenants = await admin.supabase.from("tenants").select("id");
    check(!adminTenants.error && (adminTenants.data?.length ?? 0) >= 3 && profileAdmin.role === "admin", "admin sees tenants");

    if (failures > 0) throw new Error(`${failures} RLS checks failed.`);
  } catch (error) {
    runError = error;
  } finally {
    const cleanupErrors = await deleteFixtures(userIds, tenantIds);
    if (runError && cleanupErrors.length) throw new AggregateError([runError, ...cleanupErrors], "RLS check and fixture cleanup failed.");
    if (cleanupErrors.length) throw new AggregateError(cleanupErrors, "RLS fixture cleanup failed.");
  }

  if (runError) throw runError;
}

main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exit(1); });
