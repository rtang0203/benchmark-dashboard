export interface WeekPoint {
  week: string;   // "W1" .. "W12"
  revenue: number;
}

export interface NewPatientWeek {
  week: string;   // "W1" .. "W12"
  count: number;
}

export interface Kpis {
  weekRevenue: number;
  weekRevenueDeltaPct: number;   // vs last week; signed, one decimal (e.g. 6.2, -2.8)
  mtdRevenue: number;
  activePatients: number;
  dataCurrentThrough: string;    // ISO date "2026-06-26"
}

export interface NewPatientsSummary {
  thisMonth: number;
  newPatients: number;           // this month count (=== thisMonth)
  returningPatients: number;     // this month
  newRevenue: number;            // REAL DERIVATION: revenue attributed to new patients this month
  returningRevenue: number;      // REAL DERIVATION: revenue attributed to returning patients (newRevenue + returningRevenue ~ R_month)
}

export interface ServiceCategoryRevenue {
  category: string;
  revenue: number;   // monthly revenue for this service category
}

export interface AppointmentStats {
  totalBooked: number;
  completed: number;       // === totalBooked - noShow - cancelled
  noShow: number;
  cancelled: number;
  rebooked: number;        // completed appts with a follow-up booked
  avgTicket: number;       // SEEDED ESTIMATE: completed x avgTicket ~ R_month
}

export interface Memberships {
  activeMembers: number;
  mrr: number;             // monthly recurring revenue
}

export interface RetentionCohort {
  cohortSize: number;      // new patients acquired ~90 days ago
  returned: number;        // of those, how many have returned since
}

export interface EquipmentRow {
  name: string;
  monthlyPayment: number;        // lease payment per month
  payoffBalance: number;         // remaining balance
  utilizationPct: number;        // 0 to 100
  revenueGenerated: number;      // monthly revenue attributed to this machine
  netContribution: number;       // AUTHORED: revenueGenerated - monthlyPayment - operating costs. Can be negative.
}

export interface StaffRow {
  name: string;
  role: string;
  revenueProduced: number;       // monthly
  baseComp: number;              // monthly
  incentive: number;             // monthly (totalComp & productivity computed in component)
  flagged?: boolean;             // comp high relative to revenue
}

export type RecommendationCategory = "Equipment" | "Staff" | "Retention" | "Revenue" | "Marketing";

export interface Recommendation {
  id: string;
  title: string;                 // short heading
  detail: string;                // one sentence, no em dashes
  category: RecommendationCategory;
  impactPerMonth: number;        // SEEDED ESTIMATE: dollars/mo at stake; drives sort + impact tag
}

export interface TenantData {
  id: string;
  name: string;
  kpis: Kpis;
  revenueByWeek: WeekPoint[];         // 12 entries W1..W12
  newPatients: NewPatientsSummary;
  newPatientsByWeek: NewPatientWeek[]; // 12 entries
  equipment: EquipmentRow[];           // 5 to 6 rows
  staff: StaffRow[];                   // 4 to 5 rows
  recommendations: Recommendation[];   // 4 to 5
  services: ServiceCategoryRevenue[];  // sums to ~R_month
  appointments: AppointmentStats;
  memberships: Memberships;
  retention: RetentionCohort;
}

export interface TenantMeta {
  id: string;
  slug: string;
  name: string;
}

// ---------------------------------------------------------------------------
// User roles & access control
// ---------------------------------------------------------------------------

export type UserRole = "staff" | "owner" | "admin";

export interface AppUser {
  id: string;
  name: string;
  initials: string;
  role: UserRole;
  tenantId: string | null;  // tenant uuid; null = admin (can view all tenants)
}

/** Which tabs each role can access. Staff cannot see Staff & Comp. */
export const tabAccess: Record<UserRole, readonly string[]> = {
  staff: ["overview", "new-patients", "equipment", "recommendations"],
  owner: ["overview", "new-patients", "equipment", "staff", "recommendations"],
  admin: ["overview", "new-patients", "equipment", "staff", "recommendations"],
};

