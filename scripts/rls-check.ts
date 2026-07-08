import { config } from "dotenv";
config({ path: ".env.local" });

import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !publishableKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  process.exit(1);
}

const checkedSupabaseUrl = supabaseUrl;
const checkedPublishableKey = publishableKey;

const credentials = {
  ownerA: {
    email: process.env.RLS_OWNER_A_EMAIL,
    password: process.env.RLS_OWNER_A_PASSWORD,
  },
  ownerB: {
    email: process.env.RLS_OWNER_B_EMAIL,
    password: process.env.RLS_OWNER_B_PASSWORD,
  },
  admin: {
    email: process.env.RLS_ADMIN_EMAIL,
    password: process.env.RLS_ADMIN_PASSWORD,
  },
};

for (const [label, credential] of Object.entries(credentials)) {
  if (!credential.email || !credential.password) {
    console.error(`Missing RLS credentials for ${label}.`);
    process.exit(1);
  }
}

function createPublishableClient() {
  return createClient(checkedSupabaseUrl, checkedPublishableKey, {
    auth: { persistSession: false },
  });
}

async function signIn(email: string, password: string) {
  const supabase = createPublishableClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    throw new Error(error?.message ?? `No user returned for ${email}.`);
  }
  return { supabase, userId: data.user.id };
}

let failures = 0;

function check(condition: boolean, label: string) {
  if (condition) {
    console.log(`PASS ${label}`);
  } else {
    failures += 1;
    console.log(`FAIL ${label}`);
  }
}

async function main() {
  try {
    const admin = await signIn(credentials.admin.email!, credentials.admin.password!);
    const ownerA = await signIn(credentials.ownerA.email!, credentials.ownerA.password!);
    await signIn(credentials.ownerB.email!, credentials.ownerB.password!);

    const adminTenants = await admin.supabase.from("tenants").select("id, slug").order("slug");
    if (adminTenants.error || !adminTenants.data) {
      throw new Error(adminTenants.error?.message ?? "Admin tenants query returned no data.");
    }

    const tenantA = adminTenants.data.find((tenant) => tenant.slug === "lumiere");
    const tenantB = adminTenants.data.find((tenant) => tenant.slug === "glow");
    if (!tenantA || !tenantB) {
      throw new Error("Expected lumiere and glow tenants. Run npm run seed first.");
    }

    const dataTables = [
      "monthly_summaries",
      "weekly_metrics",
      "service_revenue",
      "equipment_metrics",
      "staff_metrics",
      "recommendations",
    ] as const;

    for (const table of dataTables) {
      const result = await ownerA.supabase.from(table).select("tenant_id");
      if (result.error || !result.data) {
        check(false, `owner A can select ${table}`);
        continue;
      }
      check(
        result.data.every((row) => row.tenant_id === tenantA.id),
        `owner A only sees tenant A rows in ${table}`
      );
    }

    const ownerTenants = await ownerA.supabase.from("tenants").select("id, slug");
    check(
      !ownerTenants.error && ownerTenants.data?.length === 1 && ownerTenants.data[0].id === tenantA.id,
      "owner A sees exactly tenant A"
    );

    const ownerProfiles = await ownerA.supabase.from("profiles").select("id, tenant_id, role");
    check(
      !ownerProfiles.error &&
        ownerProfiles.data?.length === 1 &&
        ownerProfiles.data[0].id === ownerA.userId,
      "owner A sees exactly own profile"
    );

    const blockedTenant = await ownerA.supabase
      .from("monthly_summaries")
      .select("id")
      .eq("tenant_id", tenantB.id);
    check(!blockedTenant.error && blockedTenant.data?.length === 0, "owner A cannot select tenant B summary");

    check(adminTenants.data.length === 3, "admin sees three tenants");

    const insertResult = await ownerA.supabase
      .from("recommendations")
      .insert({
        tenant_id: tenantA.id,
        title: "RLS insert probe",
        detail: "This row should never be inserted.",
        category: "Revenue",
        impact_per_month: 1,
      })
      .select("id");
    check(Boolean(insertResult.error) || insertResult.data?.length === 0, "owner A cannot insert recommendations");

    const updateResult = await ownerA.supabase
      .from("monthly_summaries")
      .update({ mtd_revenue: 1 })
      .eq("tenant_id", tenantA.id)
      .select("id");
    check(Boolean(updateResult.error) || updateResult.data?.length === 0, "owner A cannot update monthly summaries");

    const deleteResult = await ownerA.supabase
      .from("weekly_metrics")
      .delete()
      .eq("tenant_id", tenantA.id)
      .select("id");
    check(Boolean(deleteResult.error) || deleteResult.data?.length === 0, "owner A cannot delete weekly metrics");
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }

  if (failures > 0) {
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
