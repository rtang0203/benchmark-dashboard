import Link from "next/link";
import { redirect } from "next/navigation";
import { createRecommendation, publishRecommendation, unpublishRecommendation } from "@/app/admin/recs/actions";
import GenerateRecommendationsForm from "@/app/admin/recs/GenerateRecommendationsForm";
import { assertAdmin, getAdminRecommendations, getCurrentProfile, getTenantData, getTenantsForUser } from "@/lib/data";
import { formatCurrency } from "@/lib/format";

function AdminEvidence({ evidence }: { evidence: unknown }) {
  if (!evidence) return <p className="text-xs text-ink-muted">No evidence.</p>;
  if (Array.isArray(evidence)) {
    return (
      <dl className="mt-2 grid gap-2 sm:grid-cols-2">
        {evidence.map((item, index) => {
          if (typeof item !== "object" || item === null || Array.isArray(item)) {
            return <div key={index} className="text-xs text-ink-muted">{JSON.stringify(item)}</div>;
          }
          const entry = item as Record<string, unknown>;
          return (
            <div key={index} className="rounded border border-line p-2 text-xs">
              <dt className="font-semibold text-ink">{String(entry.label ?? "Evidence")}</dt>
              <dd className="mt-1 text-ink-muted">{String(entry.value ?? "")}</dd>
              <dd className="text-ink-faint">{String(entry.period ?? "")}</dd>
            </div>
          );
        })}
      </dl>
    );
  }
  return (
    <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-xs text-ink-muted">
      {JSON.stringify(evidence, null, 2)}
    </pre>
  );
}

export default async function AdminRecsPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  try { assertAdmin(profile); } catch { redirect("/"); }
  const tenants = await getTenantsForUser();
  const params = await searchParams;
  const selected = tenants.find((tenant) => tenant.slug === params.tenant) ?? tenants[0];
  if (!selected) return <main className="p-6">No tenants.</main>;
  const recs = await getAdminRecommendations(selected.id, profile);
  const data = await getTenantData(selected.id, profile);
  const top = recs.filter((rec) => rec.publishedAt && rec.status === "new").sort((a, b) => (b.impactPerMonth ?? 0) - (a.impactPerMonth ?? 0))[0];
  const yesterday = data ? Math.round(data.kpis.mtdRevenue / Math.max(Number(data.kpis.dataCurrentThrough.slice(8, 10)), 1)) : 0;

  return (
    <main className="min-h-screen bg-canvas p-6 text-ink">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-center gap-3"><h1 className="text-xl font-bold text-[#16365C]">Recommendation Admin</h1><Link href="/admin" className="text-sm text-[#1C4E80]">Admin home</Link><Link href={`/?tenant=${selected.slug}`} className="text-sm text-[#1C4E80]">Dashboard</Link></div><form><select name="tenant" defaultValue={selected.slug} className="rounded border border-line px-3 py-2">{tenants.map((tenant) => <option key={tenant.id} value={tenant.slug}>{tenant.name}</option>)}</select><button className="ml-2 rounded bg-[#1C4E80] px-3 py-2 text-white">Load</button></form></header>
        <section className="grid gap-4 md:grid-cols-3"><div className="bg-card border border-line rounded-md p-4"><div className="text-[10px] uppercase text-ink-muted">Yesterday revenue</div><div className="text-xl font-bold text-[#16365C]">{formatCurrency(yesterday)}</div><p className="text-xs text-ink-muted">Estimate from MTD.</p></div><div className="bg-card border border-line rounded-md p-4 md:col-span-2"><div className="text-[10px] uppercase text-ink-muted">Digest preview</div><p className="mt-2 text-sm">Yesterday revenue: {formatCurrency(yesterday)}. Today: Schedule pending source data. Top open rec: {top?.title ?? "none"}.</p></div></section>
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-md border border-line bg-card p-4">
            <h2 className="section-title mb-3">Create recommendation</h2>
            <form action={createRecommendation} className="grid gap-3 md:grid-cols-2">
              <input type="hidden" name="tenantId" value={selected.id} />
              <input name="title" placeholder="Title" required className="rounded border border-line px-3 py-2" />
              <input name="impactPerMonth" type="number" placeholder="Impact per month" className="rounded border border-line px-3 py-2" />
              <textarea name="detail" placeholder="Detail" required className="rounded border border-line px-3 py-2 md:col-span-2" />
              <select name="category" className="rounded border border-line px-3 py-2"><option>Equipment</option><option>Staff</option><option>Retention</option><option>Revenue</option><option>Marketing</option></select>
              <select name="effort" className="rounded border border-line px-3 py-2"><option value="low">low</option><option value="med">med</option><option value="high">high</option></select>
              <input name="impactNote" placeholder="Impact note" className="rounded border border-line px-3 py-2" />
              <input name="mappedAction" placeholder="Mapped action" className="rounded border border-line px-3 py-2" />
              <select name="status" defaultValue="draft" className="rounded border border-line px-3 py-2"><option value="draft">draft</option><option value="new">new</option><option value="accepted">accepted</option><option value="in_progress">in_progress</option><option value="done">done</option><option value="measured">measured</option></select>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="published" /> Publish</label>
              <textarea name="evidence" placeholder='Evidence JSON, for example {"metric":"value"}' className="rounded border border-line px-3 py-2 md:col-span-2" />
              <button className="rounded bg-[#1C4E80] px-3 py-2 text-white md:col-span-2">Create</button>
            </form>
          </section>
          <GenerateRecommendationsForm tenantId={selected.id} />
        </div>
        <section className="overflow-x-auto rounded-md border border-line bg-card">
          <table className="w-full min-w-[960px] text-sm">
            <thead>
              <tr>
                <th className="px-3 py-2 text-left">Recommendation</th>
                <th className="px-3 py-2 text-left">Status</th>
                <th className="px-3 py-2 text-right">Impact</th>
                <th className="px-3 py-2 text-left">Published</th>
                <th className="px-3 py-2 text-left">Action</th>
              </tr>
            </thead>
            <tbody>
              {recs.map((rec) => (
                <tr key={rec.id} className="border-b border-line align-top">
                  <td className="max-w-2xl px-3 py-3">
                    <div className="font-semibold text-ink">{rec.title}</div>
                    <div className="mt-1 flex gap-2 text-xs text-ink-muted">
                      <span>{rec.category}</span>
                      <span>{rec.effort} effort</span>
                    </div>
                    <p className="mt-2 text-sm text-ink-muted">{rec.detail}</p>
                    {rec.impactPerMonth !== null && rec.impactNote ? (
                      <p className="mt-2 text-xs"><span className="font-semibold">Impact:</span> {rec.impactNote}</p>
                    ) : null}
                    <p className="mt-1 text-xs"><span className="font-semibold">First step:</span> {rec.mappedAction ?? "No mapped action."}</p>
                    <AdminEvidence evidence={rec.evidence} />
                  </td>
                  <td className="px-3 py-3">{rec.status}</td>
                  <td className="px-3 py-3 text-right">
                    {rec.impactPerMonth === null ? null : formatCurrency(rec.impactPerMonth)}
                  </td>
                  <td className="px-3 py-3">{rec.publishedAt ? "yes" : "no"}</td>
                  <td className="px-3 py-3">
                    <form action={rec.publishedAt ? unpublishRecommendation : publishRecommendation}>
                      <input type="hidden" name="id" value={rec.id} />
                      <button className="rounded border border-line px-2 py-1">{rec.publishedAt ? "Unpublish" : "Publish"}</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </main>
  );
}
