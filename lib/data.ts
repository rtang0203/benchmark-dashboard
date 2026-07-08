import { createClient } from "@/lib/supabase/server";
import type {
  AppUser,
  EquipmentRow,
  Recommendation,
  RecommendationCategory,
  ServiceCategoryRevenue,
  StaffRow,
  TenantData,
  TenantMeta,
  UserRole,
} from "@/lib/types";

type ProfileRow = {
  id: string;
  full_name: string;
  role: UserRole;
  tenant_id: string | null;
};

type TenantRow = {
  id: string;
  slug: string;
  name: string;
};

type SummaryRow = {
  week_revenue: number | string;
  week_revenue_delta_pct: number | string;
  mtd_revenue: number | string;
  active_patients: number;
  data_current_through: string;
  new_patients: number;
  returning_patients: number;
  new_revenue: number | string;
  returning_revenue: number | string;
  total_booked: number;
  completed: number;
  no_show: number;
  cancelled: number;
  rebooked: number;
  avg_ticket: number | string;
  active_members: number;
  mrr: number | string;
  retention_cohort_size: number;
  retention_returned: number;
};

type WeeklyRow = {
  revenue: number | string;
  new_patients: number;
};

type PeriodRow = {
  period: string;
};

type ServiceRow = PeriodRow & {
  category: string;
  revenue: number | string;
};

type EquipmentMetricRow = PeriodRow & {
  name: string;
  monthly_payment: number | string;
  payoff_balance: number | string;
  utilization_pct: number | string;
  revenue_generated: number | string;
  net_contribution: number | string;
};

type StaffMetricRow = PeriodRow & {
  name: string;
  role: string;
  revenue_produced: number | string;
  base_comp: number | string;
  incentive: number | string;
  flagged: boolean;
};

type RecommendationRow = {
  id: string;
  title: string;
  detail: string;
  category: RecommendationCategory;
  impact_per_month: number | string;
};

function numberValue(value: number | string) {
  const parsed = Number(value);
  return parsed;
}

function initialsFor(fullName: string) {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  const initials = words.slice(0, 2).map((word) => word[0]?.toUpperCase() ?? "").join("");
  return initials;
}

function latestPeriod<T extends PeriodRow>(rows: T[] | null) {
  if (!rows || rows.length === 0) {
    return [];
  }

  const period = rows[0].period;
  return rows.filter((row) => row.period === period);
}

export async function getCurrentProfile(): Promise<AppUser | null> {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;

  if (!userId) {
    return null;
  }

  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, role, tenant_id")
    .eq("id", userId)
    .single<ProfileRow>();

  if (error || !data) {
    return null;
  }

  return {
    id: data.id,
    name: data.full_name,
    initials: initialsFor(data.full_name),
    role: data.role,
    tenantId: data.tenant_id,
  };
}

export async function getTenantsForUser(): Promise<TenantMeta[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("tenants").select("id, slug, name").order("name");

  if (error || !data) {
    return [];
  }

  return (data as TenantRow[]).map((tenant) => ({
    id: tenant.id,
    slug: tenant.slug,
    name: tenant.name,
  }));
}

export async function getTenantData(tenantId: string): Promise<TenantData | null> {
  const supabase = await createClient();

  const [tenantResult, summaryResult, weeklyResult, serviceResult, equipmentResult, staffResult, recommendationResult] =
    await Promise.all([
      supabase.from("tenants").select("id, slug, name").eq("id", tenantId).single<TenantRow>(),
      supabase
        .from("monthly_summaries")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("period", { ascending: false })
        .limit(1)
        .maybeSingle<SummaryRow>(),
      supabase
        .from("weekly_metrics")
        .select("revenue, new_patients")
        .eq("tenant_id", tenantId)
        .order("week_start", { ascending: false })
        .limit(12),
      supabase
        .from("service_revenue")
        .select("period, category, revenue")
        .eq("tenant_id", tenantId)
        .order("period", { ascending: false })
        .order("revenue", { ascending: false })
        .order("category", { ascending: true }),
      supabase
        .from("equipment_metrics")
        .select("period, name, monthly_payment, payoff_balance, utilization_pct, revenue_generated, net_contribution")
        .eq("tenant_id", tenantId)
        .order("period", { ascending: false })
        .order("revenue_generated", { ascending: false })
        .order("name", { ascending: true }),
      supabase
        .from("staff_metrics")
        .select("period, name, role, revenue_produced, base_comp, incentive, flagged")
        .eq("tenant_id", tenantId)
        .order("period", { ascending: false })
        .order("revenue_produced", { ascending: false }),
      supabase
        .from("recommendations")
        .select("id, title, detail, category, impact_per_month")
        .eq("tenant_id", tenantId)
        .eq("status", "active")
        .order("impact_per_month", { ascending: false }),
    ]);

  if (
    tenantResult.error ||
    summaryResult.error ||
    weeklyResult.error ||
    serviceResult.error ||
    equipmentResult.error ||
    staffResult.error ||
    recommendationResult.error ||
    !tenantResult.data ||
    !summaryResult.data
  ) {
    return null;
  }

  const tenant = tenantResult.data as TenantRow;
  const summary = summaryResult.data as SummaryRow;
  const weeklyRows = ((weeklyResult.data ?? []) as WeeklyRow[]).slice().reverse();
  const serviceRows = latestPeriod((serviceResult.data ?? []) as ServiceRow[]);
  const equipmentRows = latestPeriod((equipmentResult.data ?? []) as EquipmentMetricRow[]);
  const staffRows = latestPeriod((staffResult.data ?? []) as StaffMetricRow[]);
  const recommendationRows = (recommendationResult.data ?? []) as RecommendationRow[];

  const services: ServiceCategoryRevenue[] = serviceRows.map((row) => ({
    category: row.category,
    revenue: numberValue(row.revenue),
  }));

  const equipment: EquipmentRow[] = equipmentRows.map((row) => ({
    name: row.name,
    monthlyPayment: numberValue(row.monthly_payment),
    payoffBalance: numberValue(row.payoff_balance),
    utilizationPct: numberValue(row.utilization_pct),
    revenueGenerated: numberValue(row.revenue_generated),
    netContribution: numberValue(row.net_contribution),
  }));

  const staff: StaffRow[] = staffRows.map((row) => ({
    name: row.name,
    role: row.role,
    revenueProduced: numberValue(row.revenue_produced),
    baseComp: numberValue(row.base_comp),
    incentive: numberValue(row.incentive),
    flagged: row.flagged,
  }));

  const recommendations: Recommendation[] = recommendationRows.map((row) => ({
    id: row.id,
    title: row.title,
    detail: row.detail,
    category: row.category,
    impactPerMonth: numberValue(row.impact_per_month),
  }));

  return {
    id: tenant.slug,
    name: tenant.name,
    kpis: {
      weekRevenue: numberValue(summary.week_revenue),
      weekRevenueDeltaPct: numberValue(summary.week_revenue_delta_pct),
      mtdRevenue: numberValue(summary.mtd_revenue),
      activePatients: summary.active_patients,
      dataCurrentThrough: String(summary.data_current_through),
    },
    revenueByWeek: weeklyRows.map((row, index) => ({
      week: `W${index + 1}`,
      revenue: numberValue(row.revenue),
    })),
    newPatients: {
      thisMonth: summary.new_patients,
      newPatients: summary.new_patients,
      returningPatients: summary.returning_patients,
      newRevenue: numberValue(summary.new_revenue),
      returningRevenue: numberValue(summary.returning_revenue),
    },
    newPatientsByWeek: weeklyRows.map((row, index) => ({
      week: `W${index + 1}`,
      count: row.new_patients,
    })),
    equipment,
    staff,
    recommendations,
    services,
    appointments: {
      totalBooked: summary.total_booked,
      completed: summary.completed,
      noShow: summary.no_show,
      cancelled: summary.cancelled,
      rebooked: summary.rebooked,
      avgTicket: numberValue(summary.avg_ticket),
    },
    memberships: {
      activeMembers: summary.active_members,
      mrr: numberValue(summary.mrr),
    },
    retention: {
      cohortSize: summary.retention_cohort_size,
      returned: summary.retention_returned,
    },
  };
}
