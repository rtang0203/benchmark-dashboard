import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { canAccessFeature } from "@/lib/tiers";
import type {
  AppUser,
  DataConsoleData,
  DataHealth,
  EquipmentRow,
  ImportErrorRow,
  ImportLogRow,
  Recommendation,
  RecommendationCategory,
  RecommendationEffort,
  RecommendationStatus,
  ScheduleHealth,
  ServiceCatalogEntry,
  ServiceCatalogItem,
  ServiceCategoryRevenue,
  StaffRow,
  TenantData,
  MarketIntelData,
  TenantMeta,
  Tier,
  UserRole,
} from "@/lib/types";
import { NON_OPERATING_CATEGORIES } from "@/lib/serviceCategories";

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
  gross: number | string;
  discount: number | string;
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
  import_id: string;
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

function startOfIsoWeek(dateStr: string): string {
  const date = new Date(`${dateStr}T00:00:00Z`);
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - daysSinceMonday);
  return date.toISOString().slice(0, 10);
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
function normalizeMetroKey(value: string) {
  return value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeMarketServiceCatalog(value: unknown): { id: string; name: string; category: string } | null {
  const rows = Array.isArray(value) ? value : value ? [value] : [];
  if (rows.length > 1) {
    throw new Error("A market offering resolved to multiple service catalog rows.");
  }
  if (!rows.length || typeof rows[0] !== "object") return null;
  const row = rows[0] as Record<string, unknown>;
  return {
    id: String(row.id),
    name: String(row.name),
    category: String(row.category),
  };
}

export async function getMarketIntelData(tenantId: string, viewer: AppUser): Promise<MarketIntelData> {
  assertTenantAccess(viewer, tenantId);
  const supabase = await createClient();
  const since = new Date(Date.now() - 90 * 86400000).toISOString();
  const [locationResult, eventsResult, aliasesResult, competitorsResult, runsResult, offeringResult] = await Promise.all([
    supabase.from("locations").select("metro").eq("tenant_id", tenantId).eq("is_primary", true).maybeSingle<{ metro: string | null }>(),
    supabase.from("competitor_events").select("id, competitor_id, event_type, occurred_at, detail").gte("occurred_at", since).order("occurred_at", { ascending: false }),
    supabase.from("service_aliases").select("service_catalog_id, service_catalog!inner(id, name, category, active)").eq("tenant_id", tenantId).not("service_catalog_id", "is", null).eq("service_catalog.active", true),
    supabase.from("competitors").select("id, name, website, ig_handle, rating, review_count, booking_platform, competitor_markets(metro_key)"),
    supabase.from("competitor_crawl_runs").select("competitor_id, status, completed_at").order("created_at", { ascending: false }),
    supabase.from("competitor_offerings").select("id, competitor_id, offering_type, display_name, qualifier, service_catalog_id, price_type, amount_min_minor, amount_max_minor, currency, price_unit, package_quantity, original_amount_minor, valid_from, valid_through, price_display, source_url, evidence_text, last_seen_at, service_catalog(id, name, category)"),
  ]);
  const firstError = [locationResult.error, eventsResult.error, aliasesResult.error, competitorsResult.error, runsResult.error, offeringResult.error].find((error) => error);
  if (firstError) throw new Error(firstError.message);

  const latestRun = new Map<string, { status: "processing" | "complete" | "partial" | "failed"; completed_at: string | null }>();
  for (const row of (runsResult.data ?? []) as { competitor_id: string; status: "processing" | "complete" | "partial" | "failed"; completed_at: string | null }[]) {
    if (!latestRun.has(row.competitor_id)) latestRun.set(row.competitor_id, row);
  }
  const latestCompleteRun = new Map<string, string>();
  for (const row of (runsResult.data ?? []) as { competitor_id: string; status: "processing" | "complete" | "partial" | "failed"; completed_at: string | null }[]) {
    if (row.status !== "complete" || !row.completed_at) continue;
    const current = latestCompleteRun.get(row.competitor_id);
    if (!current || row.completed_at > current) latestCompleteRun.set(row.competitor_id, row.completed_at);
  }
  const offerings = ((offeringResult.data ?? []) as Record<string, unknown>[]).map((row) => {
    const serviceCatalog = normalizeMarketServiceCatalog(row.service_catalog);
    return {
      id: String(row.id),
      competitorId: String(row.competitor_id),
      offeringType: row.offering_type as MarketIntelData["offerings"][number]["offeringType"],
      displayName: String(row.display_name),
      qualifier: row.qualifier as string | null,
      serviceCatalogId: serviceCatalog?.id ?? null,
      serviceCatalog,
      priceType: row.price_type as MarketIntelData["offerings"][number]["priceType"],
      amountMinMinor: row.amount_min_minor === null ? null : Number(row.amount_min_minor),
      amountMaxMinor: row.amount_max_minor === null ? null : Number(row.amount_max_minor),
      currency: row.currency as string | null,
      priceUnit: row.price_unit as MarketIntelData["offerings"][number]["priceUnit"],
      packageQuantity: row.package_quantity === null ? null : Number(row.package_quantity),
      originalAmountMinor: row.original_amount_minor === null ? null : Number(row.original_amount_minor),
      validFrom: row.valid_from as string | null,
      validThrough: row.valid_through as string | null,
      priceDisplay: row.price_display as string | null,
      sourceUrl: String(row.source_url),
      evidenceText: String(row.evidence_text),
      observedAt: String(row.last_seen_at),
    };
  });
  const competitors = ((competitorsResult.data ?? []) as Array<{
    id: string; name: string; website: string | null; ig_handle: string | null;
    rating: number | null; review_count: number | null; booking_platform: string | null;
    competitor_markets: { metro_key: string }[] | { metro_key: string } | null;
  }>).map((row) => {
    const run = latestRun.get(row.id);
    const marketRows = Array.isArray(row.competitor_markets) ? row.competitor_markets : row.competitor_markets ? [row.competitor_markets] : [];
    return {
      id: row.id,
      name: row.name,
      website: row.website,
      igHandle: row.ig_handle,
      rating: row.rating,
      reviewCount: row.review_count,
      bookingPlatform: row.booking_platform,
      crawlStatus: run?.status ?? null,
      crawledAt: run?.completed_at ?? null,
      latestCompleteCrawledAt: latestCompleteRun.get(row.id) ?? null,
      metroKeys: marketRows.map((market) => normalizeMetroKey(market.metro_key)).filter(Boolean),
    };
  });
  const metroName = locationResult.data?.metro?.trim();
  const tenantMetro = metroName ? { name: metroName, key: normalizeMetroKey(metroName) } : null;
  const tenantCatalogById = new Map<string, { id: string; name: string; category: string }>();
  for (const row of (aliasesResult.data ?? []) as Record<string, unknown>[]) {
    const serviceCatalog = normalizeMarketServiceCatalog(row.service_catalog);
    if (serviceCatalog) tenantCatalogById.set(serviceCatalog.id, serviceCatalog);
  }
  const tenantServiceCatalog = Array.from(tenantCatalogById.values()).sort((left, right) =>
    left.category.localeCompare(right.category) || left.name.localeCompare(right.name));
  const tenantServiceCatalogIds = tenantServiceCatalog.map((service) => service.id);
  return {
    competitors,
    offerings,
    changes: ((eventsResult.data ?? []) as { id: string; competitor_id: string | null; event_type: MarketIntelData["changes"][number]["eventType"]; occurred_at: string; detail: Record<string, unknown> }[]).map((row) => ({ id: row.id, competitorId: row.competitor_id, eventType: row.event_type, occurredAt: row.occurred_at, detail: row.detail })),
    tenantServiceCatalogIds,
    tenantServiceCatalog,
    serviceGapAvailable: tenantServiceCatalogIds.length > 0,
    tenantMetro,
  };
}

export async function getTenantDataHealth(supabase: SupabaseClient, tenantId: string): Promise<DataHealth> {
  const [latestImportResult, unresolvedImportErrorsResult, unmappedRevenueResult] = await Promise.all([
    supabase
      .from("import_logs")
      .select("finished_at")
      .eq("tenant_id", tenantId)
      .not("finished_at", "is", null)
      .order("finished_at", { ascending: false })
      .limit(1)
      .maybeSingle<{ finished_at: string }>(),
    supabase
      .from("import_errors")
      .select("id, import_logs!inner(tenant_id)", { count: "exact", head: true })
      .eq("import_logs.tenant_id", tenantId)
      .eq("resolved", false),
    supabase
      .from("service_revenue")
      .select("revenue")
      .eq("tenant_id", tenantId)
      .eq("category", "unmapped")
      .order("period", { ascending: false })
      .limit(1)
      .maybeSingle<{ revenue: number | string }>(),
  ]);
  const firstError = latestImportResult.error ?? unresolvedImportErrorsResult.error ?? unmappedRevenueResult.error;
  if (firstError) throw new Error(firstError.message);
  return {
    latestImportFinishedAt: latestImportResult.data?.finished_at ?? null,
    unresolvedImportErrors: unresolvedImportErrorsResult.count ?? 0,
    unmappedRevenue: numberValue(unmappedRevenueResult.data?.revenue),
  };
}


export async function getTenantData(tenantId: string, viewer: AppUser): Promise<TenantData | null> {
  assertTenantAccess(viewer, tenantId);
  const supabase = await createClient();
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = today.slice(0, 8) + "01";
  const currentWeekStart = startOfIsoWeek(today);

  const [tenantResult, summaryResult, weeklyResult, serviceResult, equipmentResult, staffResult, recommendationResult, servicesCatalogResult, exitIntentResult, marketIntel, cohortsResult, lapsedResult, cancelPatternsResult, bookingResult, scheduleResult, membershipPlanResult, staffSalesResult, dataHealth] =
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
        .lt("week_start", currentWeekStart)
        .order("week_start", { ascending: false })
        .limit(12),
      supabase
        .from("service_revenue")
        .select("period, category, revenue, gross, discount")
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
      getMarketIntelData(tenantId, viewer),
      supabase.from("patient_cohorts").select("*").eq("tenant_id", tenantId).order("cohort_month", { ascending: false }).limit(12),
      supabase.from("lapsed_patients").select("*").eq("tenant_id", tenantId),
      supabase.from("cancellation_patterns").select("*").eq("tenant_id", tenantId).order("day_of_week", { ascending: true }),
      supabase.from("booking_forecast").select("*").eq("tenant_id", tenantId).order("week_start", { ascending: true }),
      supabase.from("schedule_insights").select("*").eq("tenant_id", tenantId).maybeSingle(),
      supabase.from("membership_plan_summary").select("*").eq("tenant_id", tenantId).order("plan_name", { ascending: true }),
      supabase.from("staff_sales").select("*").eq("tenant_id", tenantId).order("period", { ascending: false }).order("revenue", { ascending: false }),
      getTenantDataHealth(supabase, tenantId),
    ]);

  const firstError =
    tenantResult.error ??
    summaryResult.error ??
    weeklyResult.error ??
    serviceResult.error ??
    equipmentResult.error ??
    staffResult.error ??
    recommendationResult.error ??
    servicesCatalogResult.error ??
    exitIntentResult.error ??
    cohortsResult.error ??
    lapsedResult.error ??
    cancelPatternsResult.error ??
    bookingResult.error ??
    scheduleResult.error ??
    membershipPlanResult.error ??
    staffSalesResult.error;
  if (firstError) throw new Error(firstError.message);
  if (!tenantResult.data || !summaryResult.data) return null;

  const tenant = tenantResult.data as TenantRow;
  const summary = summaryResult.data as SummaryRow;
  const weeklyRows = ((weeklyResult.data ?? []) as WeeklyRow[]).slice().reverse();
  const allServiceRows = (serviceResult.data ?? []) as ServiceRow[];
  const serviceRows = allServiceRows.filter((row) => row.period === summary.period);
  const equipmentRows = latestPeriod((equipmentResult.data ?? []) as EquipmentMetricRow[]);
  const staffRows = latestPeriod((staffResult.data ?? []) as StaffMetricRow[]);
  const recommendationRows = ((recommendationResult.data ?? []) as RecommendationRow[]).filter(
    (row) => row.status !== "snoozed" || !row.snoozed_until || row.snoozed_until <= today
  );

  const services: ServiceCategoryRevenue[] = serviceRows.map((row) => ({
    category: row.category,
    revenue: numberValue(row.revenue),
    gross: numberValue(row.gross),
    discount: numberValue(row.discount),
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
  const isAdmin = viewer.role === "admin";
  const effectiveTier = isAdmin ? "growth" : tenant.tier;
  const equipmentAllowed = isAdmin || canAccessFeature(effectiveTier, "equipment_pl");
  const staffAllowed = (isAdmin || canAccessFeature(effectiveTier, "staff_comp")) && viewer.role !== "staff";
  const recommendationsAllowed = isAdmin || canAccessFeature(effectiveTier, "recommendations");

  const noShowAndCancelled = summary.no_show + summary.cancelled;
  const openRecommendations = fullRecommendations.filter((row) => row.status === "new");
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
      amount: openRecommendations.some((row) => row.impactPerMonth === null)
        ? null
        : openRecommendations.reduce((sum, row) => sum + (row.impactPerMonth ?? 0), 0),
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
      period: summary.period,
      weekRevenue: numberValue(summary.week_revenue),
      weekRevenueDeltaPct: numberValue(summary.week_revenue_delta_pct),
      mtdRevenue: numberValue(summary.mtd_revenue),
      activePatients: summary.active_patients,
      dataCurrentThrough: String(summary.data_current_through),
    },
    dataHealth,
    revenueByWeek: weeklyRows.map((row) => ({
      week: formatWeekLabel(row.week_start),
      weekStart: row.week_start,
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
      weekStart: row.week_start,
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
    marketIntel,
    serviceCatalogItems: ((servicesCatalogResult.data ?? []) as ServiceCatalogItemRow[]).map(toServiceCatalogItem),
    exitIntent: exitIntentResult.data
      ? { intent: exitIntentResult.data.intent, setAt: exitIntentResult.data.set_at }
      : null,
    revenueQuality: (() => {
      if (allServiceRows.length === 0) return null;
      const currentRows = allServiceRows.filter((row) => row.period === summary.period);
      const gross = currentRows.reduce((sum, row) => sum + numberValue(row.gross), 0);
      const discounts = currentRows.reduce((sum, row) => sum + numberValue(row.discount), 0);
      const net = currentRows.reduce((sum, row) => sum + numberValue(row.revenue), 0);
      const operatingNet = currentRows
        .filter((row) => !NON_OPERATING_CATEGORIES[row.category])
        .reduce((sum, row) => sum + numberValue(row.revenue), 0);
      const nonOperatingNet = net - operatingNet;
      const completedPeriods = [...new Set(allServiceRows.filter((row) => row.period < monthStart).map((row) => row.period))]
        .sort()
        .reverse()
        .slice(0, 6);
      const trend = allServiceRows
        .filter((row) => completedPeriods.includes(row.period))
        .map((row) => ({ period: row.period, category: row.category, revenue: numberValue(row.revenue) }));
      return { period: summary.period, gross, discounts, net, operatingNet, nonOperatingNet, trend };
    })(),
    staffSales: (() => {
      const rows = (staffSalesResult.data ?? []) as { period: string; staff_name: string; revenue: number | string; gross: number | string; discount: number | string; transactions: number; patients: number }[];
      return rows
        .filter((row) => row.period === summary.period)
        .map((row) => ({ name: row.staff_name, revenue: numberValue(row.revenue), gross: numberValue(row.gross), discount: numberValue(row.discount), transactions: row.transactions, patients: row.patients }));
    })(),
    retentionCohorts: ((cohortsResult.data ?? []) as { cohort_month: string; cohort_size: number; returned_30: number | null; returned_60: number | null; returned_90: number | null; returned_180: number | null }[]).map((r) => ({
      cohortMonth: r.cohort_month, cohortSize: r.cohort_size, returned30: r.returned_30, returned60: r.returned_60, returned90: r.returned_90, returned180: r.returned_180,
    })),
    lapsed: ((lapsedResult.data ?? []) as { bucket: "90_179" | "180_364" | "365_plus"; patient_count: number; prior_year_spend: number | string }[]).map((r) => ({
      bucket: r.bucket, patientCount: r.patient_count, priorYearSpend: numberValue(r.prior_year_spend),
    })),
    scheduleHealth: (() => {
      const si = scheduleResult.data as { cancelled_no_rebook_count: number; cancelled_no_rebook_prior_spend: number | string } | null;
      const dow = ((cancelPatternsResult.data ?? []) as { day_of_week: number; cancelled: number; completed: number }[]).map((r) => ({
        dayOfWeek: r.day_of_week, cancelled: r.cancelled, completed: r.completed,
      }));
      const fb = ((bookingResult.data ?? []) as { week_start: string; booked: number }[]).map((r) => ({
        weekStart: r.week_start, booked: r.booked,
      }));
      if (!si && dow.length === 0 && fb.length === 0) return null;
      return {
        cancelledNoRebookCount: si ? si.cancelled_no_rebook_count : null,
        cancelledNoRebookPriorSpend: si ? numberValue(si.cancelled_no_rebook_prior_spend) : null,
        byDayOfWeek: dow,
        forwardBookings: fb,
      } satisfies ScheduleHealth;
    })(),
    membershipPlans: ((membershipPlanResult.data ?? []) as { plan_name: string; active: number; paused: number; cancelled: number; new_this_month: number }[]).map((r) => ({
      planName: r.plan_name, active: r.active, paused: r.paused, cancelled: r.cancelled, newThisMonth: r.new_this_month,
    })),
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
    .or("line_item_type.eq.Service,line_item_type.is.null")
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
      .select("id, import_id, row_number, raw, error, resolved, import_logs!inner(tenant_id)")
      .eq("import_logs.tenant_id", tenantId)
      .eq("resolved", false)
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
      importId: row.import_id,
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

  if (error) throw new Error(error.message);
  if (!data) return [];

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
