"use client";

import type { TenantData } from "@/lib/types";
import { setExitIntent } from "@/app/dashboard/actions";
import { GoalsLockedShell } from "@/components/tabs/ShellTabs";

const options = [
  { value: "no", label: "No exit plan" },
  { value: "maybe_3_5yr", label: "Maybe in 3 to 5 years" },
  { value: "yes_24mo", label: "Yes, within 24 months" },
] as const;

export default function GoalsTab({ tenant }: { tenant: TenantData }) {
  return (
    <div className="space-y-6">
      <section className="bg-card border border-line rounded-md p-4">
        <h2 className="section-title mb-3">Exit Intent</h2>
        <form action={setExitIntent} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <input type="hidden" name="tenantId" value={tenant.tenantId} />
          <label className="flex-1 text-xs font-bold uppercase tracking-wide text-ink-muted">
            Current direction
            <select name="intent" defaultValue={tenant.exitIntent?.intent ?? "no"} className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2 text-sm normal-case tracking-normal text-ink">
              {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <button className="rounded bg-[#1C4E80] px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-white">Save intent</button>
        </form>
      </section>
      <GoalsLockedShell tenant={tenant} />
    </div>
  );
}
