"use client";

import { useRouter } from "next/navigation";
import type { UserRole } from "@/lib/types";
import { navItemsForRole, type DashboardTabId } from "@/lib/navigation";

interface Props {
  activeTab: DashboardTabId;
  onSelect: (id: DashboardTabId) => void;
  role: UserRole;
  tenantSlug: string;
}

export default function Sidebar({ activeTab, onSelect, role, tenantSlug }: Props) {
  const router = useRouter();
  const tabs = navItemsForRole(role);

  return (
    <nav className="hidden md:block w-[216px] shrink-0 bg-[#16365C] py-3">
      {tabs.map((tab) => {
        const active = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            onClick={() => {
              if (tab.href) {
                router.push(`${tab.href}?tenant=${tenantSlug}`);
              } else {
                onSelect(tab.id);
              }
            }}
            className={`w-full flex items-center gap-2 px-4 py-2 text-[12.5px] border-l-[3px] focus:outline-none focus-visible:ring-1 focus-visible:ring-accent ${
              active ? "border-white bg-white/10 text-white" : "border-transparent text-white/75 hover:text-white hover:bg-white/5"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </nav>
  );
}
