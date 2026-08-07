import type { FeatureKey, Tier } from "@/lib/tiers";

export type { FeatureKey, Tier } from "@/lib/tiers";

export interface WeekPoint {
  week: string;
  weekStart: string;
  revenue: number;
}

export interface NewPatientWeek {
  week: string;
  weekStart: string;
  count: number;
}

export interface Kpis {
  period: string;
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
  gross: number;
  discount: number;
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
  importId: string;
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


export type MarketComparisonScope = "metro" | "all";
export interface MarketCompetitor {
  id: string;
  name: string;
  website: string | null;
  igHandle: string | null;
  rating: number | null;
  reviewCount: number | null;
  bookingPlatform: string | null;
  crawlStatus: "processing" | "complete" | "partial" | "failed" | null;
  crawledAt: string | null;
  latestCompleteCrawledAt: string | null;
  metroKeys: string[];
}
export interface MarketOffering {
  id: string;
  competitorId: string;
  offeringType: "service" | "membership" | "package" | "offer";
  displayName: string;
  qualifier: string | null;
  serviceCatalogId: string | null;
  serviceCatalog: { id: string; name: string; category: string } | null;
  priceType: "none" | "fixed" | "from" | "range";
  amountMinMinor: number | null;
  amountMaxMinor: number | null;
  currency: string | null;
  priceUnit: "total" | "unit" | "session" | "month" | "package" | null;
  packageQuantity: number | null;
  originalAmountMinor: number | null;
  validFrom: string | null;
  validThrough: string | null;
  priceDisplay: string | null;
  sourceUrl: string;
  evidenceText: string;
  observedAt: string;
}
export interface MarketChangeEvent {
  id: string;
  competitorId: string | null;
  eventType: "competitor_offering_added" | "competitor_offer_added" | "competitor_price_changed";
  occurredAt: string;
  detail: Record<string, unknown>;
}
export interface MarketIntelData {
  competitors: MarketCompetitor[];
  offerings: MarketOffering[];
  changes: MarketChangeEvent[];
  tenantServiceCatalogIds: string[];
  tenantServiceCatalog: { id: string; name: string; category: string }[];
  serviceGapAvailable: boolean;
  tenantMetro: { name: string; key: string } | null;
}
export interface RevenueQuality {
  period: string;
  gross: number;
  discounts: number;
  net: number;
  operatingNet: number;
  nonOperatingNet: number;
  trend: { period: string; category: string; revenue: number }[];
}
export interface StaffSalesRow { name: string; revenue: number; gross: number; discount: number; transactions: number; patients: number; }
export interface CohortRow { cohortMonth: string; cohortSize: number; returned30: number | null; returned60: number | null; returned90: number | null; returned180: number | null; }
export interface LapsedBucket { bucket: "90_179" | "180_364" | "365_plus"; patientCount: number; priorYearSpend: number; }
export interface ScheduleHealth {
  cancelledNoRebookCount: number | null;
  cancelledNoRebookPriorSpend: number | null;
  byDayOfWeek: { dayOfWeek: number; cancelled: number; completed: number }[];
  forwardBookings: { weekStart: string; booked: number }[];
}
export interface MembershipPlanRow { planName: string; active: number; paused: number; cancelled: number; newThisMonth: number; }

export interface DataHealth {
  latestImportFinishedAt: string | null;
  unresolvedImportErrors: number;
  unmappedRevenue: number;
}

export interface TenantData {
  tenantId: string;
  id: string;
  name: string;
  tier: Tier;
  kpis: Kpis;
  revenueByWeek: WeekPoint[];
  dataHealth: DataHealth;
  newPatients: NewPatientsSummary;
  newPatientsByWeek: NewPatientWeek[];
  equipment: EquipmentRow[] | null;
  staff: StaffRow[] | null;
  recommendations: Recommendation[] | null;
  services: ServiceCategoryRevenue[];
  appointments: AppointmentStats;
  memberships: Memberships;
  retention: RetentionCohort;
  lockedSummaries: Partial<Record<FeatureKey, { amount: number | null; label: string; requiredTier: Tier }>>;
  marketIntel: MarketIntelData;
  serviceCatalogItems: ServiceCatalogItem[];
  exitIntent: ExitIntentRow | null;
  revenueQuality: RevenueQuality | null;
  staffSales: StaffSalesRow[];
  retentionCohorts: CohortRow[];
  lapsed: LapsedBucket[];
  scheduleHealth: ScheduleHealth | null;
  membershipPlans: MembershipPlanRow[];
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
