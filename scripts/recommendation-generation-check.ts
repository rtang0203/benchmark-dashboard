import assert from "node:assert/strict";

import { callAnthropicRecommendationModel } from "../lib/anthropicRecommendations";
import {
  RECOMMENDATION_OUTPUT_SCHEMA,
  RECOMMENDATION_SYSTEM_PROMPT,
  buildRecommendationContext,
  generateRecommendationDrafts,
  type GeneratedRecommendationDraft,
} from "../lib/recommendationGeneration";
import {
  generateRecommendationsForAdmin,
  type GenerateRecommendationsState,
  type RecommendationGenerationDependencies,
  type RecommendationInsertRow,
} from "../lib/recommendationGenerationService";
import type { AppUser, TenantData } from "../lib/types";

const VALID_DRAFT: GeneratedRecommendationDraft = {
  title: "Call patients whose latest appointment was cancelled",
  detail: "Three patients have a latest cancelled appointment without a future booking. Call them this week because their prior spend represents at-risk retention value.",
  category: "Retention",
  impactPerMonth: null,
  impactNote: "Not quantified because trailing spend is at-risk value, not guaranteed recovery.",
  effort: "low",
  evidence: [
    {
      label: "Cancelled without future booking",
      value: "3 patients",
      period: "Latest appointment through Aug 6, 2026",
    },
  ],
  mappedAction: "Export the cancellation follow-up list and call it this week.",
};

const TENANT_FIXTURE = {
  tenantId: "private-tenant-id",
  id: "private-tenant-slug",
  name: "Private Practice Name",
  tier: "growth",
  kpis: {
    period: "2026-08-01",
    weekRevenue: 7_000,
    weekRevenueDeltaPct: 0,
    mtdRevenue: 10_000,
    activePatients: 42,
    dataCurrentThrough: "2026-08-06",
  },
  revenueByWeek: [
    { week: "Jul 27", weekStart: "2026-07-27", revenue: 6_500 },
  ],
  dataHealth: {
    latestImportFinishedAt: "2026-08-06T10:00:00.000Z",
    unresolvedImportErrors: 2,
    unmappedRevenue: 50,
  },
  newPatients: {
    thisMonth: 4,
    newPatients: 4,
    returningPatients: 12,
    newRevenue: 1_500,
    returningRevenue: 8_500,
  },
  newPatientsByWeek: [
    { week: "Jul 27", weekStart: "2026-07-27", count: 3 },
  ],
  equipment: [
    { name: "PRIVATE_EQUIPMENT", monthlyPayment: 1, payoffBalance: 1, utilizationPct: 1, revenueGenerated: 1, netContribution: 1 },
  ],
  staff: [
    { name: "PRIVATE_STAFF", role: "provider", revenueProduced: 1, baseComp: 1, incentive: 1 },
  ],
  recommendations: [
    {
      id: "private-recommendation-id",
      title: "PRIVATE_EXISTING_RECOMMENDATION",
      detail: "PRIVATE_EXISTING_DETAIL",
      category: "Revenue",
      impactPerMonth: 1,
      impactNote: null,
      effort: "low",
      status: "draft",
      evidence: null,
      mappedAction: null,
      snoozedUntil: null,
    },
  ],
  services: [
    { category: "skin", revenue: 9_000, gross: 9_500, discount: 500 },
    { category: "unmapped", revenue: 50, gross: 50, discount: 0 },
  ],
  appointments: {
    totalBooked: 20,
    completed: 16,
    noShow: 1,
    cancelled: 3,
    rebooked: 2,
    avgTicket: 625,
  },
  memberships: { activeMembers: 5, mrr: 0 },
  retention: { cohortSize: 10, returned: 4 },
  lockedSummaries: {},
  marketIntel: {
    competitors: [{
      id: "private-competitor",
      name: "PRIVATE_MARKET_INTEL",
      website: null,
      igHandle: null,
      rating: null,
      reviewCount: null,
      bookingPlatform: null,
      crawlStatus: null,
      crawledAt: null,
      latestCompleteCrawledAt: null,
      metroKeys: [],
    }],
    offerings: [],
    changes: [],
    tenantServiceCatalogIds: [],
    tenantServiceCatalog: [],
    serviceGapAvailable: false,
    tenantMetro: null,
  },
  serviceCatalogItems: [
    { id: "private", serviceKey: "private", category: "RUN", name: "PRIVATE_CATALOG", description: "private" },
  ],
  exitIntent: { intent: "yes_24mo", setAt: "PRIVATE_EXIT_INTENT" },
  revenueQuality: {
    period: "2026-08-01",
    gross: 9_550,
    discounts: 500,
    net: 9_050,
    operatingNet: 9_000,
    nonOperatingNet: 50,
    trend: [
      { period: "2026-07-01", category: "skin", revenue: 8_000 },
      { period: "2026-07-01", category: "unmapped", revenue: 40 },
    ],
  },
  staffSales: [
    { name: "PRIVATE_STAFF_SALE", revenue: 1, gross: 1, discount: 0, transactions: 1, patients: 1 },
  ],
  retentionCohorts: [
    { cohortMonth: "2026-04-01", cohortSize: 10, returned30: 2, returned60: null, returned90: null, returned180: null },
  ],
  lapsed: [
    { bucket: "90_179", patientCount: 6, priorYearSpend: 1_200 },
  ],
  scheduleHealth: {
    cancelledNoRebookCount: 3,
    cancelledNoRebookPriorSpend: 2_400,
    byDayOfWeek: [{ dayOfWeek: 1, cancelled: 2, completed: 10 }],
    forwardBookings: [{ weekStart: "2026-08-10", booked: 8 }],
  },
  membershipPlans: [
    { planName: "Club", active: 5, paused: 1, cancelled: 0, newThisMonth: 2 },
  ],
} as TenantData;

const ADMIN: AppUser = {
  id: "admin-user-id",
  name: "Admin",
  initials: "AD",
  role: "admin",
  tenantId: null,
};

const SAFE_ERROR_STATE: GenerateRecommendationsState = {
  status: "error",
  message: "Recommendation generation failed. Try again.",
};

function validOutput(drafts: GeneratedRecommendationDraft[] = [VALID_DRAFT]) {
  return { recommendations: drafts };
}

async function checkPureContract() {
  const context = buildRecommendationContext(TENANT_FIXTURE);
  assert.equal(context.schemaVersion, "recommendations.v1");
  assert.equal(context.currency, "USD");
  assert.equal(context.asOf, "2026-08-06");
  assert.equal(context.summaryPeriod, "2026-08-01");
  assert.deepEqual(context.revenue.completedWeeks, [
    { weekStart: "2026-07-27", net: 6_500, newPatients: 3 },
  ]);
  assert.equal(context.revenue.rolling7Days.ending, "2026-08-06");
  assert.equal(context.revenue.rolling7Days.deltaPct, null);
  assert.equal(context.memberships.observedMrr, null);
  assert.ok(context.dataQuality.warnings.includes(
    "Membership pricing is unavailable; do not estimate recurring revenue.",
  ));
  assert.ok(context.dataQuality.warnings.includes(
    "Unresolved import errors exist; treat aggregate metrics as potentially incomplete.",
  ));
  assert.ok(context.dataQuality.warnings.includes(
    "Unmapped revenue exists; do not infer its service category.",
  ));
  assert.deepEqual(context.patients.cohorts[0], TENANT_FIXTURE.retentionCohorts[0]);
  assert.deepEqual(context.patients.lapsed[0], {
    daysSinceLastVisit: "90-179",
    patientCount: 6,
    priorYearSpend: 1_200,
  });
  assert.ok(!context.revenue.currentServiceMix.some((row) => row.category === "unmapped"));
  assert.ok(!context.revenue.completedMonthServiceTrend.some((row) => row.category === "unmapped"));

  const serialized = JSON.stringify(context);
  for (const prohibited of [
    "private-tenant-id",
    "private-tenant-slug",
    "Private Practice Name",
    "PRIVATE_EQUIPMENT",
    "PRIVATE_STAFF",
    "PRIVATE_EXISTING_RECOMMENDATION",
    "PRIVATE_EXISTING_DETAIL",
    "PRIVATE_MARKET_INTEL",
    "PRIVATE_CATALOG",
    "PRIVATE_EXIT_INTENT",
    "PRIVATE_STAFF_SALE",
    "marketIntel",
    "exitIntent",
    "staffSales",
    "equipment",
  ]) {
    assert.ok(!serialized.includes(prohibited), `Provider context leaked ${prohibited}.`);
  }

  let calls = 0;
  const generated = await generateRecommendationDrafts(
    context,
    ["  CALL   PATIENTS WHOSE LATEST APPOINTMENT WAS CANCELLED  "],
    async (receivedContext) => {
      calls += 1;
      assert.strictEqual(receivedContext, context);
      return validOutput([
        VALID_DRAFT,
        {
          ...VALID_DRAFT,
          title: "Review current-month discounting",
          impactPerMonth: 500,
          impactNote: "$500 current-month discounts are opportunity value, not guaranteed recovery.",
        },
      ]);
    },
  );
  assert.equal(calls, 1);
  assert.equal(generated.length, 1);
  assert.equal(generated[0].title, "Review current-month discounting");
  assert.equal(generated[0].impactPerMonth, 500);
  assert.deepEqual(generated[0].evidence, VALID_DRAFT.evidence);

  const invalidResponses: unknown[] = [
    null,
    validOutput([VALID_DRAFT, VALID_DRAFT, VALID_DRAFT, VALID_DRAFT]),
    validOutput([{ ...VALID_DRAFT, category: "Marketing" } as unknown as GeneratedRecommendationDraft]),
    validOutput([{ ...VALID_DRAFT, impactPerMonth: -1 }]),
    validOutput([{ ...VALID_DRAFT, detail: "x".repeat(601) }]),
    validOutput([{ ...VALID_DRAFT, evidence: [] }]),
  ];
  for (const response of invalidResponses) {
    await assert.rejects(() => generateRecommendationDrafts(context, [], async () => response));
  }
  await assert.rejects(() => generateRecommendationDrafts(context, [], async () => {
    throw new Error("model failure");
  }), /model failure/);
}

function messageResponse(output: unknown, stopReason = "end_turn") {
  return new Response(JSON.stringify({
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-sonnet-5",
    content: [{ type: "text", text: JSON.stringify(output) }],
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 50 },
  }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

async function checkAnthropicBoundary() {
  const originalKey = process.env.ANTHROPIC_API_KEY;
  const originalModel = process.env.ANTHROPIC_RECOMMENDATION_MODEL;
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key";
  delete process.env.ANTHROPIC_RECOMMENDATION_MODEL;

  try {
    const context = buildRecommendationContext(TENANT_FIXTURE);
    const requests: Request[] = [];
    const successfulFetch: typeof fetch = async (input, init) => {
      requests.push(new Request(input, init));
      return messageResponse(validOutput());
    };
    const output = await callAnthropicRecommendationModel(context, successfulFetch);
    assert.deepEqual(output, validOutput());
    assert.equal(requests.length, 1);
    assert.equal(requests[0].method, "POST");
    assert.ok(requests[0].url.endsWith("/v1/messages"));
    assert.equal(requests[0].headers.get("x-api-key"), "test-anthropic-key");
    assert.deepEqual(await requests[0].json(), {
      model: "claude-sonnet-5",
      max_tokens: 2500,
      system: RECOMMENDATION_SYSTEM_PROMPT,
      messages: [{ role: "user", content: JSON.stringify(context) }],
      output_config: {
        format: {
          type: "json_schema",
          schema: RECOMMENDATION_OUTPUT_SCHEMA,
        },
      },
    });

    let retryableAttempts = 0;
    const retryableFetch: typeof fetch = async () => {
      retryableAttempts += 1;
      return new Response(JSON.stringify({
        type: "error",
        error: { type: "api_error", message: "temporary failure" },
      }), {
        status: 500,
        headers: { "content-type": "application/json" },
      });
    };
    await assert.rejects(() => callAnthropicRecommendationModel(context, retryableFetch));
    assert.equal(retryableAttempts, 1);

    let abnormalStopAttempts = 0;
    const abnormalStopFetch: typeof fetch = async () => {
      abnormalStopAttempts += 1;
      return messageResponse(validOutput(), "max_tokens");
    };
    await assert.rejects(
      () => callAnthropicRecommendationModel(context, abnormalStopFetch),
      /stopped with max_tokens/,
    );
    assert.equal(abnormalStopAttempts, 1);
  } finally {
    if (originalKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.ANTHROPIC_RECOMMENDATION_MODEL;
    else process.env.ANTHROPIC_RECOMMENDATION_MODEL = originalModel;
  }
}

type DependencyRecords = {
  tenantLoads: string[];
  recommendationLoads: string[];
  modelCalls: number;
  insertedBatches: RecommendationInsertRow[][];
};

function serviceDependencies(
  records: DependencyRecords,
  overrides: Partial<RecommendationGenerationDependencies> = {},
): RecommendationGenerationDependencies {
  return {
    async loadTenantData(tenantId) {
      records.tenantLoads.push(tenantId);
      return TENANT_FIXTURE;
    },
    async loadAdminRecommendations(tenantId) {
      records.recommendationLoads.push(tenantId);
      return [];
    },
    async callModel() {
      records.modelCalls += 1;
      return validOutput();
    },
    async insertDrafts(rows) {
      records.insertedBatches.push(rows);
    },
    ...overrides,
  };
}

function emptyRecords(): DependencyRecords {
  return {
    tenantLoads: [],
    recommendationLoads: [],
    modelCalls: 0,
    insertedBatches: [],
  };
}

async function checkService() {
  for (const role of ["owner", "staff"] as const) {
    const records = emptyRecords();
    const profile: AppUser = { ...ADMIN, role, tenantId: "selected-tenant-id" };
    await assert.rejects(() => generateRecommendationsForAdmin(
      profile,
      "selected-tenant-id",
      serviceDependencies(records),
    ));
    assert.deepEqual(records, emptyRecords());
  }

  const blankRecords = emptyRecords();
  assert.deepEqual(
    await generateRecommendationsForAdmin(ADMIN, " ", serviceDependencies(blankRecords)),
    { status: "error", message: "Select a practice before generating recommendations." },
  );
  assert.deepEqual(blankRecords, emptyRecords());

  const validRecords = emptyRecords();
  assert.deepEqual(
    await generateRecommendationsForAdmin(
      ADMIN,
      "selected-tenant-id",
      serviceDependencies(validRecords),
    ),
    { status: "success", message: "1 draft recommendation generated." },
  );
  assert.deepEqual(validRecords.tenantLoads, ["selected-tenant-id"]);
  assert.deepEqual(validRecords.recommendationLoads, ["selected-tenant-id"]);
  assert.equal(validRecords.modelCalls, 1);
  assert.equal(validRecords.insertedBatches.length, 1);
  assert.equal(validRecords.insertedBatches[0].length, 1);
  assert.deepEqual(validRecords.insertedBatches[0][0], {
    tenant_id: "selected-tenant-id",
    author_id: "admin-user-id",
    title: VALID_DRAFT.title,
    detail: VALID_DRAFT.detail,
    category: VALID_DRAFT.category,
    impact_per_month: null,
    impact_note: VALID_DRAFT.impactNote,
    effort: VALID_DRAFT.effort,
    evidence: VALID_DRAFT.evidence,
    mapped_action: VALID_DRAFT.mappedAction,
    status: "draft",
    published_at: null,
    snoozed_until: null,
  });

  const emptyOutputRecords = emptyRecords();
  assert.deepEqual(
    await generateRecommendationsForAdmin(
      ADMIN,
      "selected-tenant-id",
      serviceDependencies(emptyOutputRecords, {
        async callModel() {
          emptyOutputRecords.modelCalls += 1;
          return validOutput([]);
        },
      }),
    ),
    {
      status: "success",
      message: "No supported recommendations were generated from the available data.",
    },
  );
  assert.equal(emptyOutputRecords.modelCalls, 1);
  assert.deepEqual(emptyOutputRecords.insertedBatches, []);

  const originalConsoleError = console.error;
  const loggedErrors: unknown[][] = [];
  console.error = (...values: unknown[]) => { loggedErrors.push(values); };
  try {
    const loaderRecords = emptyRecords();
    const loaderError = new Error("loader exact error");
    assert.deepEqual(
      await generateRecommendationsForAdmin(
        ADMIN,
        "selected-tenant-id",
        serviceDependencies(loaderRecords, {
          async loadTenantData() { throw loaderError; },
        }),
      ),
      SAFE_ERROR_STATE,
    );
    assert.deepEqual(loaderRecords.insertedBatches, []);

    const providerRecords = emptyRecords();
    const providerError = new Error("provider exact error");
    assert.deepEqual(
      await generateRecommendationsForAdmin(
        ADMIN,
        "selected-tenant-id",
        serviceDependencies(providerRecords, {
          async callModel() {
            providerRecords.modelCalls += 1;
            throw providerError;
          },
        }),
      ),
      SAFE_ERROR_STATE,
    );
    assert.deepEqual(providerRecords.insertedBatches, []);

    const validationRecords = emptyRecords();
    assert.deepEqual(
      await generateRecommendationsForAdmin(
        ADMIN,
        "selected-tenant-id",
        serviceDependencies(validationRecords, {
          async callModel() {
            validationRecords.modelCalls += 1;
            return validOutput([{ ...VALID_DRAFT, impactPerMonth: -1 }]);
          },
        }),
      ),
      SAFE_ERROR_STATE,
    );
    assert.deepEqual(validationRecords.insertedBatches, []);

    const insertRecords = emptyRecords();
    const insertError = new Error("insert exact error");
    assert.deepEqual(
      await generateRecommendationsForAdmin(
        ADMIN,
        "selected-tenant-id",
        serviceDependencies(insertRecords, {
          async insertDrafts() { throw insertError; },
        }),
      ),
      SAFE_ERROR_STATE,
    );
    assert.deepEqual(insertRecords.insertedBatches, []);

    assert.ok(loggedErrors.some(([error]) => error === loaderError));
    assert.ok(loggedErrors.some(([error]) => error === providerError));
    assert.ok(loggedErrors.some(([error]) => error === insertError));
  } finally {
    console.error = originalConsoleError;
  }
}

async function main() {
  await checkPureContract();
  await checkAnthropicBoundary();
  await checkService();
  console.log("recommendation-generation-check passed");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
