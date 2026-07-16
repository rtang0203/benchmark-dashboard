import Link from "next/link";
import { redirect } from "next/navigation";
import { assertAdmin, getCurrentProfile } from "@/lib/data";
import { createServiceClient } from "@/lib/supabase/service";
import { approveObservation, rejectObservation } from "./actions";

export default async function MarketDataAdminPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  try { assertAdmin(profile); } catch { redirect("/"); }
  const supabase = createServiceClient();
  const [{ data: candidates, error }, { data: catalog, error: catalogError }] = await Promise.all([
    supabase.from("competitor_offering_candidates").select("id, offering_type, display_name, qualifier, price_type, price_display, source_url, evidence_text, review_reason, first_seen_at, evidence_page_id, competitors(name)").eq("review_status", "pending").order("last_seen_at", { ascending: false }),
    supabase.from("service_catalog").select("id, name").eq("active", true).order("name"),
  ]);
  if (error || catalogError) throw new Error(error?.message ?? catalogError?.message);
  return <main className="min-h-screen bg-canvas p-6 text-ink"><div className="mx-auto max-w-6xl space-y-6">
    <header className="flex items-center justify-between"><div><h1 className="text-xl font-bold text-[#16365C]">Market data review</h1><p className="mt-1 text-sm text-ink-muted">Approve exact source-backed competitor facts or reject ambiguous candidates.</p></div><Link href="/admin" className="rounded border border-line px-3 py-2 text-sm text-[#1C4E80]">Admin home</Link></header>
    {!candidates?.length ? <section className="rounded-md border border-line bg-card p-6 text-sm text-ink-muted">No pending market candidates.</section> : <section className="space-y-4">{candidates.map((candidate) => <article key={candidate.id} className="rounded-md border border-line bg-card p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="font-semibold text-[#16365C]">{candidate.competitors?.[0]?.name ?? "Unknown competitor"}: {candidate.display_name}</h2><p className="text-sm text-ink-muted">{candidate.offering_type}{candidate.qualifier ? ` · ${candidate.qualifier}` : ""} · {candidate.price_display ?? (candidate.price_type === "none" ? "Availability only" : "Unparsed price")} · captured {new Date(candidate.first_seen_at).toLocaleString()}</p></div><span className="rounded bg-amber-100 px-2 py-1 text-xs text-amber-900">{candidate.review_reason ?? "review required"}</span></div><a className="mt-3 block break-all text-sm text-[#1C4E80] underline" href={candidate.source_url} target="_blank" rel="noreferrer">{candidate.source_url}</a><blockquote className="mt-3 border-l-2 border-[#c9a14a] pl-3 text-sm text-ink-muted">{candidate.evidence_text}</blockquote><div className="mt-3 flex gap-2">{candidate.evidence_page_id ? <Link href={`/admin/market-data/archive/${candidate.evidence_page_id}`} className="rounded border border-line px-3 py-2 text-sm">Inspect archive</Link> : null}<form action={approveObservation} className="flex gap-2"><input type="hidden" name="observationId" value={candidate.id}/><select name="serviceCatalogId" className="rounded border border-line bg-canvas px-2 text-sm"><option value="">No catalog mapping</option>{catalog?.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}</select><button className="rounded bg-[#16365C] px-3 py-2 text-sm text-white">Approve</button></form><form action={rejectObservation} className="flex gap-2"><input type="hidden" name="observationId" value={candidate.id}/><input required name="reviewNote" placeholder="Rejection note" className="rounded border border-line px-2 text-sm"/><button className="rounded border border-red-300 px-3 py-2 text-sm text-red-700">Reject</button></form></div></article>)}</section>}
  </div></main>;
}
