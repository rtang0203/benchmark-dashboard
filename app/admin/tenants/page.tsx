import Link from "next/link";
import { redirect } from "next/navigation";
import { createTenantAction } from "@/app/admin/tenants/actions";
import { assertAdmin, getCurrentProfile, getTenantsForUser } from "@/lib/data";

export default async function AdminTenantsPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  try {
    assertAdmin(profile);
  } catch {
    redirect("/");
  }
  const tenants = await getTenantsForUser();

  return (
    <main className="min-h-screen bg-canvas p-6 text-ink">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-[#16365C]">Practice Admin</h1>
            <p className="mt-1 text-sm text-ink-muted">Create an import-ready practice workspace.</p>
          </div>
          <Link href="/" className="rounded border border-line px-3 py-2 text-sm text-[#1C4E80]">Dashboard</Link>
        </header>

        <section className="bg-card border border-line rounded-md p-4">
          <h2 className="section-title mb-1">Create practice</h2>
          <p className="mb-4 text-sm text-ink-muted">Creates the practice, per-practice patient hashing salt, and primary market location. The address and radius anchor future competitor discovery.</p>
          <form action={createTenantAction} className="grid gap-3 md:grid-cols-2">
            <label className="text-xs font-bold uppercase tracking-wide text-ink-muted">Practice name<input name="name" required minLength={2} maxLength={120} placeholder="The Skin Clinic" className="mt-1 w-full rounded border border-line px-3 py-2 text-sm font-normal normal-case text-ink" /></label>
            <label className="text-xs font-bold uppercase tracking-wide text-ink-muted">URL slug<input name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="the-skin-clinic" className="mt-1 w-full rounded border border-line px-3 py-2 text-sm font-normal normal-case text-ink" /></label>
            <label className="text-xs font-bold uppercase tracking-wide text-ink-muted">Primary location name<input name="locationName" required minLength={2} maxLength={120} placeholder="Main Clinic" className="mt-1 w-full rounded border border-line px-3 py-2 text-sm font-normal normal-case text-ink" /></label>
            <label className="text-xs font-bold uppercase tracking-wide text-ink-muted">Competitor radius (miles)<input name="competitorSearchRadiusMiles" type="number" required min="1" max="50" step="1" defaultValue="10" className="mt-1 w-full rounded border border-line px-3 py-2 text-sm font-normal normal-case text-ink" /></label>
            <label className="text-xs font-bold uppercase tracking-wide text-ink-muted md:col-span-2">Street address<input name="locationAddress" required minLength={5} maxLength={240} placeholder="123 Main Street, Dallas, TX 75201" className="mt-1 w-full rounded border border-line px-3 py-2 text-sm font-normal normal-case text-ink" /></label>
            <label className="text-xs font-bold uppercase tracking-wide text-ink-muted">Metro / market area<input name="metro" required minLength={2} maxLength={120} placeholder="Northwest Arkansas" className="mt-1 w-full rounded border border-line px-3 py-2 text-sm font-normal normal-case text-ink" /></label>
            <label className="text-xs font-bold uppercase tracking-wide text-ink-muted">Tier<select name="tier" defaultValue="freedom" className="mt-1 w-full rounded border border-line px-3 py-2 text-sm font-normal normal-case text-ink"><option value="freedom">Freedom</option><option value="voice">Voice</option><option value="clarity">Clarity</option><option value="growth">Growth</option></select></label>
            <div className="flex items-end"><button className="rounded bg-[#1C4E80] px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-white">Create and upload data</button></div>
          </form>
        </section>

        <section className="bg-card border border-line rounded-md p-4">
          <h2 className="section-title mb-3">Existing practices</h2>
          <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-sm"><thead><tr><th className="px-3 py-2 text-left">Practice</th><th className="px-3 py-2 text-left">Slug</th><th className="px-3 py-2 text-left">Tier</th><th className="px-3 py-2 text-right">Data</th></tr></thead><tbody>{tenants.map((tenant) => <tr key={tenant.id} className="border-b border-line"><td className="px-3 py-2 text-ink">{tenant.name}</td><td className="px-3 py-2 text-ink-muted">{tenant.slug}</td><td className="px-3 py-2 capitalize text-ink-muted">{tenant.tier}</td><td className="px-3 py-2 text-right"><Link href={`/data?tenant=${tenant.slug}`} className="text-[#1C4E80]">Open</Link></td></tr>)}</tbody></table></div>
        </section>
      </div>
    </main>
  );
}
