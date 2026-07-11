import Link from "next/link";
import { redirect } from "next/navigation";
import { assertAdmin, getCurrentProfile, getTenantsForUser } from "@/lib/data";

export default async function AdminPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  try {
    assertAdmin(profile);
  } catch {
    redirect("/");
  }
  const tenants = await getTenantsForUser();
  const dashboardHref = tenants[0] ? `/?tenant=${tenants[0].slug}` : "/";

  return (
    <main className="min-h-screen bg-canvas p-6 text-ink">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-[#16365C]">Benchmark Admin</h1>
            <p className="mt-1 text-sm text-ink-muted">Manage practices, recommendations, service requests, and market data.</p>
          </div>
          <Link href={dashboardHref} className="rounded border border-line px-3 py-2 text-sm text-[#1C4E80]">Dashboard</Link>
        </header>

        <section className="grid gap-4 md:grid-cols-4">
          <Link href="/admin/tenants" className="bg-card border border-line rounded-md p-4 transition hover:border-[#1C4E80]"><h2 className="font-bold text-[#16365C]">Practice admin</h2><p className="mt-2 text-sm text-ink-muted">Create a practice and open its Data Console for CSV import.</p></Link>
          <Link href="/admin/recs" className="bg-card border border-line rounded-md p-4 transition hover:border-[#1C4E80]"><h2 className="font-bold text-[#16365C]">Recommendation admin</h2><p className="mt-2 text-sm text-ink-muted">Create, publish, and manage client recommendations.</p></Link>
          <Link href="/admin/requests" className="bg-card border border-line rounded-md p-4 transition hover:border-[#1C4E80]"><h2 className="font-bold text-[#16365C]">Request admin</h2><p className="mt-2 text-sm text-ink-muted">Review and update client service requests.</p></Link>
          <Link href="/admin/market-data" className="bg-card border border-line rounded-md p-4 transition hover:border-[#1C4E80]"><h2 className="font-bold text-[#16365C]">Market data</h2><p className="mt-2 text-sm text-ink-muted">Review source-backed competitor prices and inspect crawl archives.</p></Link>
        </section>
      </div>
    </main>
  );
}
