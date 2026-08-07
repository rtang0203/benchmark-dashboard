import { logout } from "@/app/auth/actions";
import Dashboard from "@/components/Dashboard";
import { getCurrentProfile, getTenantData, getTenantsForUser } from "@/lib/data";
import { dashboardNavItems, type DashboardTabId } from "@/lib/navigation";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ tenant?: string; tab?: string }>;
}) {
  const profile = await getCurrentProfile();

  if (!profile) {
    return (
      <main className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <div className="bg-slate-900 border border-slate-800 rounded-md p-6 w-full max-w-sm space-y-4">
          <p className="text-sm text-slate-200">Your account is not fully set up. Contact Benchmark.</p>
          <form action={logout}>
            <button type="submit" className="w-full bg-accent text-slate-950 rounded-md py-2 text-sm font-medium hover:opacity-90">
              Sign out
            </button>
          </form>
        </div>
      </main>
    );
  }

  const tenants = await getTenantsForUser();
  const { tenant: requestedTenant, tab: requestedTab } = await searchParams;
  const targetId =
    profile.tenantId ??
    tenants.find((tenant) => tenant.slug === requestedTenant)?.id ??
    tenants[0]?.id;
  const initialTab: DashboardTabId = dashboardNavItems.some((item) => item.id === requestedTab && !item.href) ? (requestedTab as DashboardTabId) : "performance";

  if (!targetId) {
    return (
      <main className="min-h-screen bg-canvas text-ink flex items-center justify-center p-6">
        <div className="bg-card border border-line rounded-md p-6 text-sm text-ink-muted">
          No data yet for this practice.
        </div>
      </main>
    );
  }

  const data = await getTenantData(targetId, profile);

  if (!data) {
    return (
      <main className="min-h-screen bg-canvas text-ink flex items-center justify-center p-6">
        <div className="bg-card border border-line rounded-md p-6 text-sm text-ink-muted">
          No data yet for this practice.
        </div>
      </main>
    );
  }

  return <Dashboard key={data.tenantId} initialData={data} profile={profile} tenants={tenants} initialTab={initialTab} />;
}
