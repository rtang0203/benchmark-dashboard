import Link from "next/link";
import { redirect } from "next/navigation";
import { assertAdmin, getAdminServiceRequests, getCurrentProfile } from "@/lib/data";
import { updateServiceRequestStatus } from "@/app/admin/requests/actions";

export default async function AdminRequestsPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  try { assertAdmin(profile); } catch { redirect("/"); }
  const requests = await getAdminServiceRequests(profile);

  return (
    <main className="min-h-screen bg-canvas p-6 text-ink">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex items-center justify-between"><h1 className="text-xl font-bold text-[#16365C]">Service Requests</h1><div className="flex gap-3 text-sm text-[#1C4E80]"><Link href="/admin">Admin home</Link><Link href="/">Dashboard</Link></div></header>
        <div className="space-y-4">
          {requests.map((request) => {
            const attachmentPath = typeof request.context.attachmentPath === "string" ? request.context.attachmentPath : null;
            return (
              <article key={request.id} className="bg-card border border-line rounded-md p-4">
                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div><h2 className="font-bold text-[#16365C]">{request.serviceKey}</h2><p className="text-sm text-ink-muted">{request.tenantName} by {request.requesterName} on {request.createdAt}</p><p className="mt-2 text-sm text-ink">{request.note ?? "No note"}</p></div>
                  <form action={updateServiceRequestStatus} className="flex gap-2"><input type="hidden" name="id" value={request.id} /><select name="status" defaultValue={request.status} className="rounded border border-line px-2 py-1 text-sm"><option value="new">new</option><option value="in_progress">in progress</option><option value="closed">closed</option></select><button className="rounded bg-[#1C4E80] px-3 py-1 text-sm text-white">Save</button></form>
                </div>
                <div className="mt-3 grid gap-2 md:grid-cols-2"><pre className="rounded bg-row-hover p-3 text-xs text-ink-muted whitespace-pre-wrap">{JSON.stringify(request.context, null, 2)}</pre><div className="text-sm text-ink-muted"><div><b className="text-ink">Latest exit intent:</b> {request.exitIntent ?? "none"}</div>{attachmentPath && <div className="mt-2"><b className="text-ink">Attachment path:</b> {attachmentPath}</div>}</div></div>
              </article>
            );
          })}
          {!requests.length && <div className="bg-card border border-line rounded-md p-4 text-sm text-ink-muted">No requests yet.</div>}
        </div>
      </div>
    </main>
  );
}
