"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AppUser, TenantData, TenantMeta } from "@/lib/types";
import type { CanvasTheme } from "@/lib/theme";
import TopBar from "@/components/TopBar";
import Sidebar from "@/components/Sidebar";
import OverviewTab from "@/components/tabs/OverviewTab";
import NewPatientsTab from "@/components/tabs/NewPatientsTab";
import EquipmentTab from "@/components/tabs/EquipmentTab";
import StaffTab from "@/components/tabs/StaffTab";
import RecommendationsTab from "@/components/tabs/RecommendationsTab";
import MobileDrawer from "@/components/MobileDrawer";

function ActiveTab({ tabId, tenant, theme }: { tabId: string; tenant: TenantData; theme: CanvasTheme }) {
  switch (tabId) {
    case "new-patients":    return <NewPatientsTab tenant={tenant} theme={theme} />;
    case "equipment":       return <EquipmentTab tenant={tenant} />;
    case "staff":           return <StaffTab tenant={tenant} />;
    case "recommendations": return <RecommendationsTab tenant={tenant} />;
    default:                return <OverviewTab tenant={tenant} theme={theme} />;
  }
}

export default function Dashboard({
  initialData,
  profile,
  tenants,
}: {
  initialData: TenantData;
  profile: AppUser;
  tenants: TenantMeta[];
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState("overview");
  const [canvasTheme, setCanvasTheme] = useState<CanvasTheme>("light");
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const onTenantChange = (slug: string) => {
    router.push(`/?tenant=${slug}`);
  };

  return (
    <div className="flex flex-col h-screen">
      <TopBar
        tenants={tenants}
        tenantSlug={initialData.id}
        tenantName={initialData.name}
        onTenantChange={onTenantChange}
        profile={profile}
        canvasTheme={canvasTheme}
        onCanvasThemeChange={setCanvasTheme}
        onMenuToggle={() => setIsMobileMenuOpen(true)}
      />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar activeTab={activeTab} onSelect={setActiveTab} role={profile.role} />
        <main data-canvas={canvasTheme} className="flex-1 overflow-auto p-4 md:p-6 bg-canvas text-ink">
          <ActiveTab tabId={activeTab} tenant={initialData} theme={canvasTheme} />
        </main>
      </div>
      <MobileDrawer
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        role={profile.role}
        tenants={tenants}
        tenantSlug={initialData.id}
        tenantName={initialData.name}
        onTenantChange={onTenantChange}
        profile={profile}
        canvasTheme={canvasTheme}
        onCanvasThemeChange={setCanvasTheme}
      />
    </div>
  );
}
