"use client";

import type { TenantData } from "@/lib/types";
import { createServiceRequest } from "@/app/dashboard/actions";
import { MAX_UPLOAD_BYTES } from "@/lib/uploadLimits";

const requestCards = [
  { key: "find_buyer", title: "Find me a buyer", description: "Start a confidential buyer search with Benchmark context attached." },
  { key: "equipment_quote", title: "Check this equipment quote", description: "Upload a quote and ask Benchmark to review the economics.", file: true },
  { key: "equipment_sourcing", title: "Source equipment", description: "Ask Benchmark to source options for a planned equipment purchase." },
  { key: "hire_injector", title: "Hire an injector", description: "Request help finding and evaluating injector candidates." },
  { key: "lease_negotiation", title: "Negotiate my lease", description: "Ask Benchmark to review leverage and next steps for a lease negotiation." },
  { key: "peptide_program", title: "Launch peptides/wellness", description: "Request a launch plan for peptides or a wellness program." },
];

export default function ServicesTab({ tenant }: { tenant: TenantData }) {
  return (
    <div className="space-y-6">
      <section>
        <h2 className="section-title mb-3">One Request Away</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {requestCards.map((card) => (
            <form key={card.key} action={createServiceRequest} className="bg-card border border-line rounded-md p-4 space-y-3">
              <input type="hidden" name="tenantId" value={tenant.tenantId} />
              <input type="hidden" name="serviceKey" value={card.key} />
              <div>
                <h3 className="text-sm font-bold text-[#16365C]">{card.title}</h3>
                <p className="mt-1 text-xs text-ink-muted">{card.description}</p>
              </div>
              <textarea name="note" rows={2} placeholder="Optional note" className="w-full rounded-md border border-line px-3 py-2 text-sm text-ink" />
              {card.file && <input name="attachment" type="file" className="block w-full text-xs text-ink-muted" data-max-bytes={MAX_UPLOAD_BYTES} />}
              <button className="rounded bg-[#1C4E80] px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-white">Request</button>
            </form>
          ))}
        </div>
      </section>

      <section className="bg-card border border-line rounded-md overflow-x-auto">
        <h2 className="section-title m-4 mb-3">Project Catalog</h2>
        <table className="w-full min-w-[600px] text-sm">
          <thead><tr><th className="px-3 py-2 text-left">Category</th><th className="px-3 py-2 text-left">Project</th><th className="px-3 py-2 text-left">Description</th></tr></thead>
          <tbody>
            {tenant.serviceCatalogItems.map((item) => (
              <tr key={item.id} className="border-b border-line">
                <td className="px-3 py-2 font-bold text-[#16365C]">{item.category}</td>
                <td className="px-3 py-2 text-ink">{item.name}</td>
                <td className="px-3 py-2 text-ink-muted">{item.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
