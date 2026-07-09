"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AppUser, DataConsoleData, TenantData, TenantMeta } from "@/lib/types";
import TopBar from "@/components/TopBar";
import Sidebar from "@/components/Sidebar";
import MobileDrawer from "@/components/MobileDrawer";
import DataConsole from "@/components/data/DataConsole";

export default function DataPageShell({ tenant, data, profile, tenants }: { tenant: TenantData; data: DataConsoleData; profile: AppUser; tenants: TenantMeta[] }) {
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const onTenantChange = (slug: string) => router.push(`/data?tenant=${slug}`);
  const onSelectTab = (tab: string) => router.push(`/?tenant=${tenant.id}&tab=${tab}`);
  return (
    <div className="flex h-screen flex-col">
      <TopBar tenants={tenants} tenantSlug={tenant.id} tenantName={tenant.name} onTenantChange={onTenantChange} profile={profile} onMenuToggle={() => setMobileOpen(true)} />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar activeTab="data" onSelect={onSelectTab} role={profile.role} tenantSlug={tenant.id} />
        <main className="flex-1 overflow-auto bg-canvas p-4 text-ink md:p-6"><DataConsole tenant={tenant} data={data} profile={profile} /></main>
      </div>
      <MobileDrawer isOpen={mobileOpen} onClose={() => setMobileOpen(false)} activeTab="data" onSelectTab={onSelectTab} role={profile.role} tenants={tenants} tenantSlug={tenant.id} tenantName={tenant.name} onTenantChange={onTenantChange} profile={profile} />
    </div>
  );
}
