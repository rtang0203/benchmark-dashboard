import type { UserRole } from "@/lib/types";

export type DashboardTabId =
  | "home"
  | "performance"
  | "benchmark"
  | "market_intel"
  | "money"
  | "verification"
  | "recommendations"
  | "goals"
  | "services"
  | "data";

export interface NavItem {
  id: DashboardTabId;
  label: string;
  href?: string;
}

export const dashboardNavItems: readonly NavItem[] = [
  { id: "home", label: "Home" },
  { id: "performance", label: "Performance" },
  { id: "benchmark", label: "Benchmark" },
  { id: "market_intel", label: "Market Intel" },
  { id: "money", label: "Money" },
  { id: "verification", label: "Verification" },
  { id: "recommendations", label: "Recommendations" },
  { id: "goals", label: "Goals" },
  { id: "services", label: "Services" },
  { id: "data", label: "Data", href: "/data" },
];

export function navItemsForRole(role: UserRole) {
  void role;
  return dashboardNavItems;
}
