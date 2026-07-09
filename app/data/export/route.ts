import { NextRequest } from "next/server";
import { getCurrentProfile, assertTenantAccess, getTenantsForUser } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";

function csvEscape(value: unknown) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(rows: Record<string, unknown>[]) {
  if (!rows.length) return "";
  const headers = Object.keys(rows[0]);
  return [headers.join(","), ...rows.map((row) => headers.map((header) => csvEscape(row[header])).join(","))].join("\n");
}

export async function GET(request: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile) return new Response("Unauthorized", { status: 401 });

  const type = request.nextUrl.searchParams.get("type");
  if (!type || !["appointments", "transactions", "memberships"].includes(type)) {
    return new Response("Invalid export type", { status: 400 });
  }

  const tenants = await getTenantsForUser();
  const requestedSlug = request.nextUrl.searchParams.get("tenant");
  const tenantId = profile.tenantId ?? tenants.find((tenant) => tenant.slug === requestedSlug)?.id ?? tenants[0]?.id;
  if (!tenantId) return new Response("Tenant not found", { status: 404 });
  assertTenantAccess(profile, tenantId);

  const supabase = await createClient();
  let rows: Record<string, unknown>[] = [];
  if (type === "appointments") {
    const { data, error } = await supabase.from("appointments").select("id, tenant_id, patient_id, external_id, scheduled_at, duration_min, status, source, created_at").eq("tenant_id", tenantId).order("scheduled_at");
    if (error) return new Response(error.message, { status: 500 });
    rows = (data ?? []) as Record<string, unknown>[];
  } else if (type === "transactions") {
    const { data, error } = await supabase.from("transaction_lines").select("id, tenant_id, appointment_id, patient_id, provider_id, occurred_at, raw_service_name, service_catalog_id, quantity, gross_amount, discount_amount, net_amount, external_id, created_at").eq("tenant_id", tenantId).order("occurred_at");
    if (error) return new Response(error.message, { status: 500 });
    rows = (data ?? []) as Record<string, unknown>[];
  } else {
    const { data, error } = await supabase.from("memberships").select("id, tenant_id, patient_id, plan_name, mrr_amount, started_at, ended_at, status, created_at").eq("tenant_id", tenantId).order("started_at");
    if (error) return new Response(error.message, { status: 500 });
    rows = (data ?? []) as Record<string, unknown>[];
  }

  return new Response(toCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${type}.csv"`,
    },
  });
}
