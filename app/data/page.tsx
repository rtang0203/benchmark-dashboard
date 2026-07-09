import { redirect } from "next/navigation";
import DataPageShell from "@/components/data/DataPageShell";
import { getCurrentProfile, getDataConsoleData, getTenantData, getTenantsForUser } from "@/lib/data";

export default async function DataPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");

  const tenants = await getTenantsForUser();
  const { tenant: requestedTenant } = await searchParams;
  const targetId = profile.tenantId ?? tenants.find((tenant) => tenant.slug === requestedTenant)?.id ?? tenants[0]?.id;
  if (!targetId) {
    return <main className="min-h-screen bg-canvas p-6 text-ink">No data yet for this practice.</main>;
  }

  const tenantData = await getTenantData(targetId, profile);
  if (!tenantData) {
    return <main className="min-h-screen bg-canvas p-6 text-ink">No data yet for this practice.</main>;
  }
  const dataConsole = await getDataConsoleData(targetId, profile);
  return <DataPageShell tenant={tenantData} data={dataConsole} profile={profile} tenants={tenants} />;
}
