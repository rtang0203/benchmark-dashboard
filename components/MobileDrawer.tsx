"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { UserRole, TenantMeta, AppUser } from "@/lib/types";
import { navItemsForRole, type DashboardTabId } from "@/lib/navigation";
import { logout } from "@/app/auth/actions";
import { X } from "@/components/ui/icons";

interface MobileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: DashboardTabId;
  onSelectTab: (id: DashboardTabId) => void;
  role: UserRole;
  tenants: TenantMeta[];
  tenantSlug: string;
  tenantName: string;
  onTenantChange: (slug: string) => void;
  profile: AppUser;
}

export default function MobileDrawer({
  isOpen,
  onClose,
  activeTab,
  onSelectTab,
  role,
  tenants,
  tenantSlug,
  tenantName,
  onTenantChange,
  profile,
}: MobileDrawerProps) {
  const router = useRouter();
  useEffect(() => {
    if (!isOpen) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = original; };
  }, [isOpen]);

  if (!isOpen) return null;
  const tabs = navItemsForRole(role);

  return (
    <div className="fixed inset-0 z-40 md:hidden">
      <button aria-label="Close navigation" className="absolute inset-0 bg-black/40" onClick={onClose} />
      <aside className="absolute left-0 top-0 h-full w-80 max-w-[85vw] bg-[#16365C] text-white shadow-xl">
        <div className="flex items-center justify-between h-14 px-4 border-b border-white/10 bg-[#0F2540]">
          <div>
            <div className="text-sm font-semibold">Benchmark</div>
            <div className="text-[11px] text-white/55">{tenantName}</div>
          </div>
          <button onClick={onClose} aria-label="Close menu" className="text-white/70 hover:text-white"><X className="h-5 w-5" /></button>
        </div>

        <div className="p-3 space-y-4">
          <div className="space-y-1">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => {
                  if (tab.href) router.push(`${tab.href}?tenant=${tenantSlug}`);
                  else onSelectTab(tab.id);
                  onClose();
                }}
                className={`block w-full text-left px-3 py-2 border-l-[3px] text-[12.5px] ${activeTab === tab.id ? "border-white bg-white/10 text-white" : "border-transparent text-white/75"}`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="border-t border-white/10 pt-3">
            <label className="block text-[10px] uppercase tracking-wide text-white/55 mb-1">Practice</label>
            {profile.role === "admin" ? (
              <select value={tenantSlug} onChange={(event) => { onTenantChange(event.target.value); onClose(); }} className="w-full rounded border border-white/10 bg-[#0F2540] px-2 py-2 text-sm text-white">
                {tenants.map((tenant) => <option key={tenant.id} value={tenant.slug}>{tenant.name}</option>)}
              </select>
            ) : (
              <div className="rounded border border-white/10 bg-white/5 px-2 py-2 text-sm text-white/80">{tenantName}</div>
            )}
          </div>

          <div className="border-t border-white/10 pt-3">
            <div className="text-sm font-medium">{profile.name}</div>
            <div className="text-[11px] uppercase tracking-wide text-white/55">{profile.role}</div>
            {profile.role === "admin" && <div className="mt-2 flex flex-wrap gap-2"><button onClick={() => { router.push("/admin"); onClose(); }} className="rounded bg-white/10 px-3 py-2 text-sm hover:bg-white/15">Admin home</button><button onClick={() => { router.push("/admin/tenants"); onClose(); }} className="rounded bg-white/10 px-3 py-2 text-sm hover:bg-white/15">Practice admin</button><button onClick={() => { router.push("/admin/market-data"); onClose(); }} className="rounded bg-white/10 px-3 py-2 text-sm hover:bg-white/15">Market data</button></div>}
            <form action={logout} className="mt-2">
              <button type="submit" className="rounded bg-white/10 px-3 py-2 text-sm hover:bg-white/15">Sign out</button>
            </form>
          </div>
        </div>
      </aside>
    </div>
  );
}
