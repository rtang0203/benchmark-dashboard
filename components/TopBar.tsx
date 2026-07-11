"use client";

import { useState } from "react";
import Link from "next/link";
import type { TenantMeta, AppUser } from "@/lib/types";
import { logout } from "@/app/auth/actions";
import { ChevronDown, Menu } from "@/components/ui/icons";

interface Props {
  tenants: TenantMeta[];
  tenantSlug: string;
  tenantName: string;
  onTenantChange: (slug: string) => void;
  profile: AppUser;
  onMenuToggle?: () => void;
}

function Dropdown({ label, children }: { label: React.ReactNode; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button onClick={() => setOpen((v) => !v)} className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-3 py-1.5 text-[12px] text-white hover:bg-white/10">
        {label}
        <ChevronDown className="h-3 w-3" />
      </button>
      {open && (
        <>
          <button aria-label="Close menu" className="fixed inset-0 z-10 cursor-default" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-20 mt-2 min-w-56 rounded-md border border-line bg-white p-1 text-ink shadow-lg">
            {children(() => setOpen(false))}
          </div>
        </>
      )}
    </div>
  );
}

export default function TopBar({ tenants, tenantSlug, tenantName, onTenantChange, profile, onMenuToggle }: Props) {
  return (
    <header className="h-14 shrink-0 flex items-center justify-between px-5 border-b border-white/10 bg-[#0F2540]">
      <div className="flex items-center gap-3">
        <button type="button" onClick={onMenuToggle} className="md:hidden text-white/80 hover:text-white" aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
        <div className="h-7 w-7 rounded bg-accent" />
        <div>
          <div className="text-sm font-semibold tracking-wide text-white">Benchmark</div>
          <div className="text-[11px] text-white/55">Practice intelligence</div>
        </div>
      </div>

      <div className="hidden md:flex items-center gap-4">
        <Dropdown label={tenantName}>
          {(close) => (
            <div>
              {profile.role === "admin" ? tenants.map((tenant) => (
                <button key={tenant.id} onClick={() => { onTenantChange(tenant.slug); close(); }} className={`block w-full text-left rounded px-3 py-2 text-sm hover:bg-row-hover ${tenant.slug === tenantSlug ? "font-semibold text-[#16365C]" : "text-ink"}`}>
                  {tenant.name}
                </button>
              )) : (
                <div className="px-3 py-2 text-sm text-ink-muted">{tenantName}</div>
              )}
            </div>
          )}
        </Dropdown>

        <Dropdown label={<span>{profile.initials}</span>}>
          {() => (
            <div className="space-y-1">
              <div className="px-3 py-2 border-b border-line">
                <div className="text-sm font-medium text-ink">{profile.name}</div>
                <div className="text-[11px] uppercase tracking-wide text-ink-muted">{profile.role}</div>
              </div>
              {profile.role === "admin" && (
                <>
                  <Link href="/admin" className="block rounded px-3 py-2 text-sm hover:bg-row-hover">Admin home</Link>
                  <Link href="/admin/tenants" className="block rounded px-3 py-2 text-sm hover:bg-row-hover">Practice admin</Link>
                  <Link href={`/admin/recs?tenant=${tenantSlug}`} className="block rounded px-3 py-2 text-sm hover:bg-row-hover">Recommendation admin</Link>
                  <Link href="/admin/requests" className="block rounded px-3 py-2 text-sm hover:bg-row-hover">Request admin</Link>
                  <Link href="/admin/market-data" className="block rounded px-3 py-2 text-sm hover:bg-row-hover">Market data</Link>
                </>
              )}
              <form action={logout}>
                <button type="submit" className="block w-full rounded px-3 py-2 text-left text-sm hover:bg-row-hover">Sign out</button>
              </form>
            </div>
          )}
        </Dropdown>
      </div>
    </header>
  );
}
