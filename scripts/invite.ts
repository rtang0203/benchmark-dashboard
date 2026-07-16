import { config } from "dotenv";
config({ path: ".env.local" });

import { createClient } from "@supabase/supabase-js";
import type { UserRole } from "../lib/types";

const usage = 'Usage: npm run invite -- --email a@b.com --name "Casey Morgan" --role owner --tenant the-skin-clinic';
const roles: Record<UserRole, true> = { admin: true, owner: true, staff: true };
const args = new Map<string, string>();

for (let index = 2; index < process.argv.length; index += 2) {
  const key = process.argv[index];
  const value = process.argv[index + 1];
  if (!key?.startsWith("--") || !value || key === "--") {
    console.error(usage);
    process.exit(1);
  }
  args.set(key.slice(2), value);
}

const email = args.get("email");
const name = args.get("name");
const role = args.get("role") as UserRole | undefined;
const tenantSlug = args.get("tenant");

if (!email || !name || !role || !roles[role]) {
  console.error(usage);
  process.exit(1);
}

if ((role === "admin" && tenantSlug) || (role !== "admin" && !tenantSlug)) {
  console.error(usage);
  process.exit(1);
}

const checkedEmail = email;
const checkedName = name;
const checkedRole = role;
const checkedTenantSlug = tenantSlug;

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;

if (!supabaseUrl || !secretKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY.");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, secretKey, {
  auth: { persistSession: false },
});

async function main() {
  let tenantId: string | null = null;

  if (checkedRole !== "admin") {
    const tenantResult = await supabase.from("tenants").select("id").eq("slug", checkedTenantSlug).single();
    if (tenantResult.error || !tenantResult.data) {
      console.error(`Tenant ${checkedTenantSlug} was not found. Create it through /admin/tenants.`);
      process.exit(1);
    }
    tenantId = tenantResult.data.id as string;
  }

  const inviteResult = await supabase.auth.admin.inviteUserByEmail(checkedEmail, {
    data: { full_name: checkedName },
    redirectTo: process.env.SITE_URL ?? "http://localhost:3000",
  });

  if (inviteResult.error) {
    const message = inviteResult.error.message;
    if (message.toLowerCase().includes("already")) {
      console.error(`${message}. Delete the user in the Supabase dashboard or use password reset.`);
    } else {
      console.error(message);
    }
    process.exit(1);
  }

  const userId = inviteResult.data.user?.id;
  if (!userId) {
    console.error("Invite succeeded without a returned user id.");
    process.exit(1);
  }

  const profileResult = await supabase.from("profiles").upsert({
    id: userId,
    full_name: checkedName,
    role: checkedRole,
    tenant_id: tenantId,
  });

  if (profileResult.error) {
    console.error(profileResult.error.message);
    process.exit(1);
  }

  console.log(`User id: ${userId}`);
  console.log("Invite email sent.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
