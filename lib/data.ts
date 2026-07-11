import { createClient } from "@/lib/supabase/server";
import { canAccessFeature } from "@/lib/tiers";
import type {
  AppUser,
  DataConsoleData,
  EquipmentRow,
  ImportErrorRow,
  ImportLogRow,
  Recommendation,
  RecommendationCategory,
  RecommendationEffort,
  RecommendationStatus,
  ServiceCatalogEntry,
  ServiceCatalogItem,
  ServiceCategoryRevenue,
  StaffRow,
  TenantData,
  TenantMeta,
  Tier,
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
  tier: Tier;
};

type SummaryRow = {
  period: string;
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
  week_start: string;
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
  impact_per_month: number | string | null;
  impact_note: string | null;
  effort: RecommendationEffort;
  status: RecommendationStatus;
  evidence: unknown | null;
  mapped_action: string | null;
  snoozed_until: string | null;
  published_at?: string | null;
};

type ServiceCatalogItemRow = {
  id: string;
  service_key: string;
  category: "GROW" | "RUN" | "MONEY" | "EXIT";
  name: string;
  description: string;
};

type ImportLogDbRow = {
  id: string;
  filename: string;
  template: string;
  rows_total: number;
  rows_ok: number;
  rows_error: number;
  status: "processing" | "complete" | "failed";
  started_at: string;
  finished_at: string | null;
};

type ImportErrorDbRow = {
  id: string;
  row_number: number;
  raw: Record<string, unknown>;
  error: string;
  resolved: boolean;
};

type ServiceCatalogDbRow = {
  id: string;
  category: string;
  name: string;
};

export interface AdminRecommendation extends Recommendation {
  tenantId: string;
  publishedAt: string | null;
  authorId: string | null;
}

export interface AdminServiceRequest {
  id: string;
  tenantId: string;
  tenantName: string;
  requesterName: string;
  serviceKey: string;
  note: string | null;
  status: "new" | "in_progress" | "closed";
  context: Record<string, unknown>;
  createdAt: string;
  exitIntent: string | null;
}

function numberValue(value: number | string | null | undefined) {
  return Number(value ?? 0);
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Format a week_start date string (YYYY-MM-DD) as "Mon D", e.g. "Jun 29". */
function formatWeekLabel(dateStr: string): string {
  const [, m, d] = dateStr.split("-");
  return `${SHORT_MONTHS[Number(m) - 1]} ${Number(d)}`;
}

function initialsFor(fullName: string) {
  return fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "U";
}

function latestPeriod<T extends PeriodRow>(rows: T[] | null) {
  if (!rows || rows.length === 0) {
    return [];
  }

  const period = rows[0].period;
  return rows.filter((row) => row.period === period);
}

function requireAuthorized(condition: boolean, message = "Not authorized") {
  if (!condition) {
    throw new Error(message);
  }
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

export async function requireCurrentProfile(): Promise<AppUser> {
  const profile = await getCurrentProfile();
  if (!profile) {
    throw new Error("Authentication required");
  }
  return profile;
}

export function assertTenantAccess(profile: AppUser, tenantId: string) {
  requireAuthorized(profile.role === "admin" || profile.tenantId === tenantId);
}

export function assertOwnerOrAdmin(profile: AppUser, tenantId: string) {
  requireAuthorized(profile.role === "admin" || (profile.role === "owner" && profile.tenantId === tenantId));
}

export function assertAdmin(profile: AppUser) {
  requireAuthorized(profile.role === "admin");
}

export async function getTenantsForUser(): Promise<TenantMeta[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("tenants").select("id, slug, name, tier").order("name");

  if (error || !data) {
    return [];
  }

  return (data as TenantRow[]).map((tenant) => ({
    id: tenant.id,
    slug: tenant.slug,
    name: tenant.name,
    tier: tenant.tier,
  }));
}

function toRecommendation(row: RecommendationRow): Recommendation {
  return {
    id: row.id,
    title: row.title,
    detail: row.detail,
    category: row.category,
    impactPerMonth: row.impact_per_month === null ? null : numberValue(row.impact_per_month),
    impactNote: row.impact_note,
    effort: row.effort,
    status: row.status,
    evidence: row.evidence,
    mappedAction: row.mapped_action,
    snoozedUntil: row.snoozed_until,
  };
}

function toServiceCatalogItem(row: ServiceCatalogItemRow): ServiceCatalogItem {
  return {
    id: row.id,
    serviceKey: row.service_key,
    category: row.category,
    name: row.name,
    description: row.description,
  };
}

export async function getTenantData(tenantId: string, viewer?: AppUser): Promise<TenantData | null> {
  const supabase = await createClient();
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = today.slice(0, 8) + "01";

  if (viewer) {
    assertTenantAccess(viewer, tenantId);
  }

  const [tenantResult, summaryResult, weeklyResult, serviceResult, equipmentResult, staffResult, recommendationResult, servicesCatalogResult, exitIntentResult] =
    await Promise.all([
      supabase.from("tenants").select("id, slug, name, tier").eq("id", tenantId).single<TenantRow>(),
      supabase
        .from("monthly_summaries")
        .select("*")
        .eq("tenant_id", tenantId)
        .lte("period", monthStart)
        .order("period", { ascending: false })
        .limit(1)
        .maybeSingle<SummaryRow>(),
      supabase
        .from("weekly_metrics")
        .select("week_start, revenue, new_patients")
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
        .select("id, title, detail, category, impact_per_month, impact_note, effort, status, evidence, mapped_action, snoozed_until, published_at")
        .eq("tenant_id", tenantId)
        .not("published_at", "is", null)
        .not("status", "in", "(draft,dismissed)")
        .order("impact_per_month", { ascending: false, nullsFirst: false }),
      supabase
        .from("services_catalog_items")
        .select("id, service_key, category, name, description")
        .eq("active", true)
        .order("sort_order", { ascending: true }),
      supabase
        .from("exit_intents")
        .select("intent, set_at")
        .eq("tenant_id", tenantId)
        .order("set_at", { ascending: false })
        .limit(1)
        .maybeSingle<{ intent: "no" | "maybe_3_5yr" | "yes_24mo"; set_at: string }>(),
    ]);

  if (
    tenantResult.error ||
    summaryResult.error ||
    weeklyResult.error ||
    serviceResult.error ||
    equipmentResult.error ||
    staffResult.error ||
    recommendationResult.error ||
    servicesCatalogResult.error ||
    exitIntentResult.error ||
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
  const recommendationRows = ((recommendationResult.data ?? []) as RecommendationRow[]).filter(
    (row) => row.status !== "snoozed" || !row.snoozed_until || row.snoozed_until <= today
  );

  const services: ServiceCategoryRevenue[] = serviceRows.map((row) => ({
    category: row.category,
    revenue: numberValue(row.revenue),
  }));

  const fullEquipment: EquipmentRow[] = equipmentRows.map((row) => ({
    name: row.name,
    monthlyPayment: numberValue(row.monthly_payment),
    payoffBalance: numberValue(row.payoff_balance),
    utilizationPct: numberValue(row.utilization_pct),
    revenueGenerated: numberValue(row.revenue_generated),
    netContribution: numberValue(row.net_contribution),
  }));

  const fullStaff: StaffRow[] = staffRows.map((row) => ({
    name: row.name,
    role: row.role,
    revenueProduced: numberValue(row.revenue_produced),
    baseComp: numberValue(row.base_comp),
    incentive: numberValue(row.incentive),
    flagged: row.flagged,
  }));

  const fullRecommendations = recommendationRows.map(toRecommendation);
  const isAdmin = viewer?.role === "admin";
  const effectiveTier = isAdmin ? "growth" : tenant.tier;
  const equipmentAllowed = isAdmin || canAccessFeature(effectiveTier, "equipment_pl");
  const staffAllowed = (isAdmin || canAccessFeature(effectiveTier, "staff_comp")) && viewer?.role !== "staff";
  const recommendationsAllowed = isAdmin || canAccessFeature(effectiveTier, "recommendations");

  const noShowAndCancelled = summary.no_show + summary.cancelled;
  const lockedSummaries: TenantData["lockedSummaries"] = {
    money_finder_full: {
      amount: noShowAndCancelled * numberValue(summary.avg_ticket),
      label: "Potential monthly leakage",
      requiredTier: "clarity",
    },
    equipment_pl: {
      amount: fullEquipment.reduce((sum, row) => sum + Math.abs(Math.min(row.netContribution, 0)), 0),
      label: "Equipment drag found",
      requiredTier: "clarity",
    },
    staff_comp: {
      amount: fullRecommendations
        .filter((row) => row.category === "Staff" && row.status === "new")
        .reduce((sum, row) => sum + (row.impactPerMonth ?? 0), 0),
      label: "Comp opportunity",
      requiredTier: "clarity",
    },
    recommendations: {
      amount: fullRecommendations
        .filter((row) => row.status === "new")
        .reduce((sum, row) => sum + (row.impactPerMonth ?? 0), 0),
      label: "Open recommendation value",
      requiredTier: "clarity",
    },
  };

  return {
    tenantId: tenant.id,
    id: tenant.slug,
    name: tenant.name,
    tier: tenant.tier,
    kpis: {
      weekRevenue: numberValue(summary.week_revenue),
      weekRevenueDeltaPct: numberValue(summary.week_revenue_delta_pct),
      mtdRevenue: numberValue(summary.mtd_revenue),
      activePatients: summary.active_patients,
      dataCurrentThrough: String(summary.data_current_through),
    },
    revenueByWeek: weeklyRows.map((row) => ({
      week: formatWeekLabel(row.week_start),
      revenue: numberValue(row.revenue),
    })),
    newPatients: {
      thisMonth: summary.new_patients,
      newPatients: summary.new_patients,
      returningPatients: summary.returning_patients,
      newRevenue: numberValue(summary.new_revenue),
      returningRevenue: numberValue(summary.returning_revenue),
    },
    newPatientsByWeek: weeklyRows.map((row) => ({
      week: formatWeekLabel(row.week_start),
      count: row.new_patients,
    })),
    equipment: equipmentAllowed ? fullEquipment : null,
    staff: staffAllowed ? fullStaff : null,
    recommendations: recommendationsAllowed ? fullRecommendations : null,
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
    lockedSummaries,
    serviceCatalogItems: ((servicesCatalogResult.data ?? []) as ServiceCatalogItemRow[]).map(toServiceCatalogItem),
    exitIntent: exitIntentResult.data
      ? { intent: exitIntentResult.data.intent, setAt: exitIntentResult.data.set_at }
      : null,
  };
}

export async function getUnmappedServiceNames(tenantId: string, viewer?: AppUser): Promise<string[]> {
  if (viewer) {
    assertTenantAccess(viewer, tenantId);
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transaction_lines")
    .select("raw_service_name")
    .eq("tenant_id", tenantId)
    .is("service_catalog_id", null)
    .order("raw_service_name", { ascending: true });

  if (error || !data) {
    return [];
  }

  return Array.from(new Set((data as { raw_service_name: string }[]).map((row) => row.raw_service_name))).sort();
}

export async function getDataConsoleData(tenantId: string, viewer: AppUser): Promise<DataConsoleData> {
  assertTenantAccess(viewer, tenantId);
  const supabase = await createClient();

  const [logs, errors, unmappedServices, serviceCatalog, summary, latestImport] = await Promise.all([
    supabase
      .from("import_logs")
      .select("id, filename, template, rows_total, rows_ok, rows_error, status, started_at, finished_at")
      .eq("tenant_id", tenantId)
      .order("started_at", { ascending: false })
      .limit(20),
    supabase
      .from("import_errors")
      .select("id, row_number, raw, error, resolved, import_logs!inner(tenant_id)")
      .eq("import_logs.tenant_id", tenantId)
      .order("row_number", { ascending: true })
      .limit(50),
    getUnmappedServiceNames(tenantId),
    supabase
      .from("service_catalog")
      .select("id, category, name")
      .eq("active", true)
      .order("category", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("monthly_summaries")
      .select("data_current_through")
      .eq("tenant_id", tenantId)
      .order("period", { ascending: false })
      .limit(1)
      .maybeSingle<{ data_current_through: string }>(),
    supabase
      .from("import_logs")
      .select("finished_at")
      .eq("tenant_id", tenantId)
      .not("finished_at", "is", null)
      .order("finished_at", { ascending: false })
      .limit(1)
      .maybeSingle<{ finished_at: string }>(),
  ]);

  return {
    importLogs: ((logs.data ?? []) as ImportLogDbRow[]).map((row): ImportLogRow => ({
      id: row.id,
      filename: row.filename,
      template: row.template,
      rowsTotal: row.rows_total,
      rowsOk: row.rows_ok,
      rowsError: row.rows_error,
      status: row.status,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
    })),
    importErrors: ((errors.data ?? []) as ImportErrorDbRow[]).map((row): ImportErrorRow => ({
      id: row.id,
      rowNumber: row.row_number,
      raw: row.raw,
      error: row.error,
      resolved: row.resolved,
    })),
    unmappedServices,
    serviceCatalog: ((serviceCatalog.data ?? []) as ServiceCatalogDbRow[]).map((row): ServiceCatalogEntry => ({
      id: row.id,
      category: row.category,
      name: row.name,
    })),
    latestDataCurrentThrough: summary.data?.data_current_through ?? null,
    latestImportFinishedAt: latestImport.data?.finished_at ?? null,
  };
}

export async function getAdminRecommendations(tenantId: string, viewer: AppUser): Promise<AdminRecommendation[]> {
  assertAdmin(viewer);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("recommendations")
    .select("id, tenant_id, title, detail, category, impact_per_month, impact_note, effort, status, evidence, mapped_action, snoozed_until, published_at, author_id")
    .eq("tenant_id", tenantId)
    .order("published_at", { ascending: true, nullsFirst: true })
    .order("status", { ascending: true })
    .order("impact_per_month", { ascending: false, nullsFirst: false });

  if (error || !data) {
    return [];
  }

  return (data as (RecommendationRow & { tenant_id: string; author_id: string | null; published_at: string | null })[]).map((row) => ({
    ...toRecommendation(row),
    tenantId: row.tenant_id,
    publishedAt: row.published_at,
    authorId: row.author_id,
  }));
}

export async function getAdminServiceRequests(viewer: AppUser): Promise<AdminServiceRequest[]> {
  assertAdmin(viewer);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("service_requests")
    .select("id, tenant_id, service_key, note, status, context, created_at, tenants(name), profiles(full_name)")
    .order("created_at", { ascending: false });

  if (error || !data) {
    return [];
  }

  const { data: intents } = await supabase
    .from("exit_intents")
    .select("tenant_id, intent, set_at")
    .order("set_at", { ascending: false });
  const latestIntent = new Map<string, string>();
  for (const intent of (intents ?? []) as { tenant_id: string; intent: string }[]) {
    if (!latestIntent.has(intent.tenant_id)) {
      latestIntent.set(intent.tenant_id, intent.intent);
    }
  }

  return (data as unknown as Array<{
    id: string;
    tenant_id: string;
    service_key: string;
    note: string | null;
    status: "new" | "in_progress" | "closed";
    context: Record<string, unknown>;
    created_at: string;
    tenants: { name: string } | null;
    profiles: { full_name: string } | null;
  }>).map((row) => ({
    id: row.id,
    tenantId: row.tenant_id,
    tenantName: row.tenants?.name ?? "Unknown tenant",
    requesterName: row.profiles?.full_name ?? "Unknown user",
    serviceKey: row.service_key,
    note: row.note,
    status: row.status,
    context: row.context,
    createdAt: row.created_at,
    exitIntent: latestIntent.get(row.tenant_id) ?? null,
  }));
}
