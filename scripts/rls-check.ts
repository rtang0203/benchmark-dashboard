import { config } from "dotenv";
config({ path: ".env.local" });

import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !publishableKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  process.exit(1);
}

const credentials = {
  ownerA: { email: process.env.RLS_OWNER_A_EMAIL, password: process.env.RLS_OWNER_A_PASSWORD },
  ownerB: { email: process.env.RLS_OWNER_B_EMAIL, password: process.env.RLS_OWNER_B_PASSWORD },
  admin: { email: process.env.RLS_ADMIN_EMAIL, password: process.env.RLS_ADMIN_PASSWORD },
};

for (const [label, credential] of Object.entries(credentials)) {
  if (!credential.email || !credential.password) {
    console.error(`Missing ${label} RLS credentials.`);
    process.exit(1);
  }
}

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

async function profileFor(client: ReturnType<typeof createPublishableClient>, userId: string) {
  const { data, error } = await client.from("profiles").select("tenant_id, role").eq("id", userId).single<{ tenant_id: string | null; role: string }>();
  if (error || !data) throw new Error(error?.message ?? "profile missing");
  return data;
}

async function countRows(client: ReturnType<typeof createPublishableClient>, table: string, tenantId?: string | null) {
  let query = client.from(table).select("id", { count: "exact", head: true });
  if (tenantId) query = query.eq("tenant_id", tenantId);
  const { count, error } = await query;
  if (error) return { count: 0, error };
  return { count: count ?? 0, error: null };
}

async function main() {
  const ownerA = await signIn(credentials.ownerA.email!, credentials.ownerA.password!);
  const ownerB = await signIn(credentials.ownerB.email!, credentials.ownerB.password!);
  const admin = await signIn(credentials.admin.email!, credentials.admin.password!);
  const profileA = await profileFor(ownerA.supabase, ownerA.userId);
  const profileB = await profileFor(ownerB.supabase, ownerB.userId);
  const profileAdmin = await profileFor(admin.supabase, admin.userId);
  if (!profileA.tenant_id || !profileB.tenant_id) throw new Error("Owner tenants are required.");

  const tenantScopedTables = [
    "monthly_summaries", "weekly_metrics", "service_revenue", "equipment_metrics", "staff_metrics", "recommendations",
    "patients", "appointments", "transaction_lines", "memberships", "providers", "locations", "service_aliases", "import_logs", "service_requests", "exit_intents", "attributions",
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

  for (const table of ["competitor_crawl_runs", "competitor_offering_observations"]) {
    const probe = await ownerA.supabase.from(table).select("id", { count: "exact", head: true });
    check(!probe.error, `owner A can query RLS-protected ${table}`);
  }
  const aliasProbe = await ownerA.supabase.from("competitor_service_aliases").select("raw_name_key", { count: "exact", head: true });
  check(Boolean(aliasProbe.error) || (aliasProbe.count ?? 0) === 0, "owner A cannot read admin-only competitor service aliases");
  const pendingWrite = await ownerA.supabase.from("competitor_offering_observations").insert({
    crawl_run_id: "00000000-0000-0000-0000-000000000000",
    snapshot_id: "00000000-0000-0000-0000-000000000000",
    competitor_id: "00000000-0000-0000-0000-000000000000",
    offering_key: "service:probe:base:none:0",
    offering_type: "service",
    display_name: "probe",
    price_type: "none",
    source_url: "https://example.test",
    evidence_text: "probe",
    observed_at: new Date().toISOString(),
    source_fingerprint: "rls-probe",
  });
  check(Boolean(pendingWrite.error), "authenticated user cannot mutate observations");
  const publishProbe = await ownerA.supabase.rpc("publish_competitor_observation", { p_observation_id: "00000000-0000-0000-0000-000000000000" });
  check(Boolean(publishProbe.error), "authenticated user cannot execute publisher");

  const writeProbes = [
    ownerA.supabase.from("patients").insert({ tenant_id: profileA.tenant_id, external_hash: "rls-probe" }),
    ownerA.supabase.from("appointments").insert({ tenant_id: profileA.tenant_id, patient_id: "00000000-0000-0000-0000-000000000000", scheduled_at: new Date().toISOString(), status: "booked" }),
    ownerA.supabase.from("transaction_lines").insert({ tenant_id: profileA.tenant_id, occurred_at: new Date().toISOString(), raw_service_name: "probe", gross_amount: 1, net_amount: 1 }),
    ownerA.supabase.from("import_logs").insert({ tenant_id: profileA.tenant_id, filename: "probe.csv", template: "generic", status: "processing" }),
  ];
  const writeResults = await Promise.all(writeProbes);
  writeResults.forEach((result, index) => check(Boolean(result.error), `owner write denial ${index + 1}`));

  const adminTenants = await admin.supabase.from("tenants").select("id");
  check(!adminTenants.error && (adminTenants.data?.length ?? 0) >= 2 && profileAdmin.role === "admin", "admin sees seeded tenants");

  if (failures > 0) process.exit(1);
}

main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exit(1); });
