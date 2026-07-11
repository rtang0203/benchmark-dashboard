"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AppUser, TenantData, TenantMeta } from "@/lib/types";
import { canAccessFeature } from "@/lib/tiers";
import type { DashboardTabId } from "@/lib/navigation";
import TopBar from "@/components/TopBar";
import Sidebar from "@/components/Sidebar";
import MobileDrawer from "@/components/MobileDrawer";
import HomeTab from "@/components/tabs/HomeTab";
import PerformanceTab from "@/components/tabs/PerformanceTab";
import RecommendationsTab from "@/components/tabs/RecommendationsTab";
import GoalsTab from "@/components/tabs/GoalsTab";
import ServicesTab from "@/components/tabs/ServicesTab";
import { BenchmarkTab, MoneyTab, VerificationTab } from "@/components/tabs/ShellTabs";
import MarketIntelTab from "@/components/tabs/MarketIntelTab";



function ActiveTab({ tabId, tenant, profile }: { tabId: DashboardTabId; tenant: TenantData; profile: AppUser }) {
  switch (tabId) {
    case "performance":
      return <PerformanceTab tenant={tenant} showStaff={profile.role !== "staff"} />;
    case "benchmark":
      return <BenchmarkTab tier={tenant.tier} />;
    case "market_intel":
      return <MarketIntelTab tenant={tenant} profile={profile} />;
    case "money":
      return <MoneyTab tier={tenant.tier} />;
    case "verification":
      return <VerificationTab tier={tenant.tier} />;
    case "recommendations":
      return <RecommendationsTab tenant={tenant} />;
    case "goals":
      return <GoalsTab tenant={tenant} />;
    case "services":
      return <ServicesTab tenant={tenant} />;
    case "home":
    default:
      return <HomeTab tenant={tenant} tier={tenant.tier} />;
  }
}

export default function Dashboard({ initialData, profile, tenants, initialTab = "home" }: { initialData: TenantData; profile: AppUser; tenants: TenantMeta[]; initialTab?: DashboardTabId }) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<DashboardTabId>(initialTab);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const visibleData: TenantData = {
    ...initialData,
    equipment: canAccessFeature(initialData.tier, "equipment_pl") ? initialData.equipment : null,
    staff: canAccessFeature(initialData.tier, "staff_comp") ? initialData.staff : null,
    recommendations: canAccessFeature(initialData.tier, "recommendations") ? initialData.recommendations : null,
  };
  const onTenantChange = (slug: string) => router.push(`/?tenant=${slug}`);

  return (
    <div className="flex h-screen flex-col">
      <TopBar tenants={tenants} tenantSlug={initialData.id} tenantName={initialData.name} onTenantChange={onTenantChange} profile={profile} onMenuToggle={() => setIsMobileMenuOpen(true)} />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar activeTab={activeTab} onSelect={setActiveTab} role={profile.role} tenantSlug={initialData.id} />
        <main className="flex-1 overflow-auto bg-canvas text-ink">
          <div className="p-4 md:p-6"><ActiveTab tabId={activeTab} tenant={visibleData} profile={profile} /></div>
        </main>
      </div>
      <MobileDrawer isOpen={isMobileMenuOpen} onClose={() => setIsMobileMenuOpen(false)} activeTab={activeTab} onSelectTab={setActiveTab} role={profile.role} tenants={tenants} tenantSlug={initialData.id} tenantName={initialData.name} onTenantChange={onTenantChange} profile={profile} />
    </div>
  );
}
