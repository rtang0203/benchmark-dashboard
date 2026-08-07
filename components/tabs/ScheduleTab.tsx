"use client";

import type { TenantData } from "@/lib/types";
import KpiTile from "@/components/ui/KpiTile";
import { formatCurrency, formatDate } from "@/lib/format";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function ScheduleTab({ tenant }: { tenant: TenantData }) {
  if (!tenant.scheduleHealth) return <p className="text-sm text-ink-faint">No data yet.</p>;

  const sh = tenant.scheduleHealth;
  const maxBooked = Math.max(...sh.forwardBookings.map((e) => e.booked), 0) || 1;

  return (
    <div className="flex flex-col gap-6">
      <KpiTile
        label="Cancelled, not rebooked"
        value={sh.cancelledNoRebookCount === null ? "No data" : String(sh.cancelledNoRebookCount)}
      >
        <p className="text-xs text-ink-faint mt-1">
          {sh.cancelledNoRebookPriorSpend === null
            ? "Prior-year spend unavailable"
            : `${formatCurrency(sh.cancelledNoRebookPriorSpend)} prior-year spend`}
        </p>
      </KpiTile>

      <div className="bg-card border border-line rounded-md p-4">
        <h3 className="section-title mb-3">Cancellation rate by day of week</h3>
        <div className="flex flex-col gap-2.5">
          {sh.byDayOfWeek.map((entry) => {
            const total = entry.cancelled + entry.completed;
            const rate = total > 0 ? entry.cancelled / total : 0;
            return (
              <div key={entry.dayOfWeek} className="grid grid-cols-[10rem_1fr_auto] items-center gap-3">
                <span className="text-xs text-ink-muted truncate">{DAY_LABELS[entry.dayOfWeek]}</span>
                <span className="h-2 rounded-sm bg-row-hover overflow-hidden">
                  <span className="block h-full rounded-sm bg-gold" style={{ width: `${rate * 100}%` }} />
                </span>
                <span className="text-xs font-mono tabular-nums text-ink whitespace-nowrap">
                  {Math.round(rate * 100)}% ({entry.cancelled} cancelled)
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="bg-card border border-line rounded-md p-4">
        <h3 className="section-title mb-3">Booked appointments, next 8 weeks</h3>
        <div className="flex flex-col gap-2.5">
          {sh.forwardBookings.map((entry) => (
            <div key={entry.weekStart} className="grid grid-cols-[10rem_1fr_auto] items-center gap-3">
              <span className="text-xs text-ink-muted truncate">{formatDate(entry.weekStart)}</span>
              <span className="h-2 rounded-sm bg-row-hover overflow-hidden">
                <span className="block h-full rounded-sm bg-gold" style={{ width: `${(entry.booked / maxBooked) * 100}%` }} />
              </span>
              <span className="text-xs font-mono tabular-nums text-ink whitespace-nowrap">
                {entry.booked} booked
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
