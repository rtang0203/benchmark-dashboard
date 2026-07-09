import type { FeatureKey, Tier } from "@/lib/tiers";

export type { FeatureKey, Tier } from "@/lib/tiers";

export interface WeekPoint {
  week: string;
  revenue: number;
}

export interface NewPatientWeek {
  week: string;
  count: number;
}

export interface Kpis {
  weekRevenue: number;
  weekRevenueDeltaPct: number;
  mtdRevenue: number;
  activePatients: number;
  dataCurrentThrough: string;
}

export interface NewPatientsSummary {
  thisMonth: number;
  newPatients: number;
  returningPatients: number;
  newRevenue: number;
  returningRevenue: number;
}

export interface ServiceCategoryRevenue {
  category: string;
  revenue: number;
}

export interface AppointmentStats {
  totalBooked: number;
  completed: number;
  noShow: number;
  cancelled: number;
  rebooked: number;
  avgTicket: number;
}

export interface Memberships {
  activeMembers: number;
  mrr: number;
}

export interface RetentionCohort {
  cohortSize: number;
  returned: number;
}

export interface EquipmentRow {
  name: string;
  monthlyPayment: number;
  payoffBalance: number;
  utilizationPct: number;
  revenueGenerated: number;
  netContribution: number;
}

export interface StaffRow {
  name: string;
  role: string;
  revenueProduced: number;
  baseComp: number;
  incentive: number;
  flagged?: boolean;
}

export type RecommendationCategory = "Equipment" | "Staff" | "Retention" | "Revenue" | "Marketing";
export type RecommendationStatus = "draft" | "new" | "accepted" | "in_progress" | "done" | "measured" | "dismissed" | "snoozed";
export type RecommendationEffort = "low" | "med" | "high";

export interface Recommendation {
  id: string;
  title: string;
  detail: string;
  category: RecommendationCategory;
  impactPerMonth: number | null;
  impactNote: string | null;
  effort: RecommendationEffort;
  status: RecommendationStatus;
  evidence: unknown | null;
  mappedAction: string | null;
  snoozedUntil: string | null;
}

export interface ServiceCatalogItem {
  id: string;
  serviceKey: string;
  category: "GROW" | "RUN" | "MONEY" | "EXIT";
  name: string;
  description: string;
}

export interface ServiceCatalogEntry {
  id: string;
  category: string;
  name: string;
}

export interface ImportLogRow {
  id: string;
  filename: string;
  template: string;
  rowsTotal: number;
  rowsOk: number;
  rowsError: number;
  status: "processing" | "complete" | "failed";
  startedAt: string;
  finishedAt: string | null;
}

export interface ImportErrorRow {
  id: string;
  rowNumber: number;
  raw: Record<string, unknown>;
  error: string;
  resolved: boolean;
}

export interface DataConsoleData {
  importLogs: ImportLogRow[];
  importErrors: ImportErrorRow[];
  unmappedServices: string[];
  serviceCatalog: ServiceCatalogEntry[];
  latestImportFinishedAt: string | null;
  latestDataCurrentThrough: string | null;
}

export interface ExitIntentRow {
  intent: "no" | "maybe_3_5yr" | "yes_24mo";
  setAt: string;
}

export interface TenantData {
  tenantId: string;
  id: string;
  name: string;
  tier: Tier;
  kpis: Kpis;
  revenueByWeek: WeekPoint[];
  newPatients: NewPatientsSummary;
  newPatientsByWeek: NewPatientWeek[];
  equipment: EquipmentRow[] | null;
  staff: StaffRow[] | null;
  recommendations: Recommendation[] | null;
  services: ServiceCategoryRevenue[];
  appointments: AppointmentStats;
  memberships: Memberships;
  retention: RetentionCohort;
  lockedSummaries: Partial<Record<FeatureKey, { amount: number; label: string; requiredTier: Tier }>>;
  serviceCatalogItems: ServiceCatalogItem[];
  exitIntent: ExitIntentRow | null;
}

export interface TenantMeta {
  id: string;
  slug: string;
  name: string;
  tier: Tier;
}

export type UserRole = "staff" | "owner" | "admin";

export interface AppUser {
  id: string;
  name: string;
  initials: string;
  role: UserRole;
  tenantId: string | null;
}
