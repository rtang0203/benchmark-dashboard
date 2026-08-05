import { createHash, randomUUID } from "crypto";
import Papa from "papaparse";
import { createServiceClient } from "@/lib/supabase/service";
import { validateMappedHeaders } from "@/lib/import/pii";
import { compatibleRecordTypes, getTemplate, missingRequiredFieldMappings, resolveColumnMap, requiredFields, type ColumnMap, type CsvTemplateId, type ImportRecordType } from "@/lib/import/templates";

export interface IngestCsvInput {
  tenantId: string;
  operatorId: string;
  filename: string;
  templateId: CsvTemplateId;
  recordType: ImportRecordType;
  csvText: string;
  columnMap: ColumnMap;
}

export interface IngestCsvResult {
  importId: string;
  rowsTotal: number;
  rowsOk: number;
  rowsError: number;
  status: "complete" | "failed";
  error?: string;
}

type RawRow = Record<string, string>;
type SourceRow = RawRow & { [SOURCE_ROW_NUMBER]: number };

type SupabaseService = ReturnType<typeof createServiceClient>;

type PatientAliasRow = {
  alias_hash: string;
  patient_id: string;
  is_ambiguous: boolean;
};

type PatientLookup = {
  id: string;
  external_hash: string;
  first_seen: string | null;
};

type PatientCacheEntry = {
  earliestFirstSeen: string | null;
  value: Promise<string>;
};

type ImportCache = {
  preloaded: PreloadedPatientData;
  appointments: Map<string, Promise<string | null>>;
  patients: Map<string, PatientCacheEntry>;
  providers: Map<string, Promise<string | null>>;
  serviceCatalogs: Map<string, Promise<string | null>>;
};

type PreloadedPatientData = {
  aliasesByHash: Map<string, PatientAliasRow>;
  patientsByHash: Map<string, PatientLookup>;
  patientsById: Map<string, PatientLookup>;
};

const IMPORT_BATCH_SIZE = 16;

function cachedValue<T>(cache: Map<string, Promise<T>>, key: string, loader: () => Promise<T>) {
  const cached = cache.get(key);
  if (cached) return cached;

  const pending = loader();
  cache.set(key, pending);
  void pending.catch(() => cache.delete(key));
  return pending;
}

const SOURCE_ROW_NUMBER = Symbol("sourceRowNumber");

type PreparedEvent = {
  externalId: string | null;
  sourceRowNumber: number;
  payload: Record<string, unknown>;
  row: SourceRow;
};

const EVENT_WRITE_CHUNK_SIZE = 250;

function normalizePatientIdentifier(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function patientHash(salt: string, value: string) {
  return createHash("sha256").update(salt).update(normalizePatientIdentifier(value)).digest("hex");
}

function normalizeName(value: string) {
  return value.trim().toLowerCase().replace(/[\p{P}$+<=>^`|~]/gu, "").replace(/\s+/g, " ");
}

function levenshtein(a: string, b: string) {
  const dp = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i += 1) dp[i][0] = i;
  for (let j = 0; j <= b.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

function get(row: RawRow, columnMap: ColumnMap, field: keyof ColumnMap) {
  const header = columnMap[field];
  return header ? String(row[header] ?? "").trim() : "";
}

function parseNumber(value: string, field: string) {
  const normalized = value.replace(/[$,]/g, "").trim();
  if (!normalized) return null;
  const number = Number(normalized);
  if (!Number.isFinite(number)) {
    throw new Error(`${field} must be a number.`);
  }
  return number;
}

function parseDate(value: string, field: string) {
  const parsed = new Date(value);
  if (!value || Number.isNaN(parsed.getTime())) {
    throw new Error(`${field} must be a valid date.`);
  }
  return parsed.toISOString();
}

function parseDateOnly(value: string, field: string) {
  return parseDate(value, field).slice(0, 10);
}

function canonicalStatus(raw: string, templateId: CsvTemplateId, recordType: ImportRecordType) {
  const normalized = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const mapped = getTemplate(templateId).statusMap[normalized] ?? normalized;
  if (recordType === "memberships") {
    if (["active", "cancelled", "paused"].includes(mapped)) return mapped;
  } else if (["booked", "completed", "no_show", "cancelled", "other"].includes(mapped)) {
    return mapped;
  }
  return "other";
}

function sanitize(row: RawRow, columnMap: ColumnMap) {
  const clean: Record<string, string> = {};
  for (const [field, header] of Object.entries(columnMap)) {
    // Patient identifiers may be names. They are hashed for event storage and never persisted in import errors.
    if (!header || field === "patientIdentifier" || field === "patientAliasIdentifier") continue;
    clean[field] = String(row[header] ?? "").trim();
  }
  return clean;
}

async function getOrCreateSalt(supabase: SupabaseService, tenantId: string) {
  const { data } = await supabase.from("tenant_secrets").select("patient_salt").eq("tenant_id", tenantId).maybeSingle<{ patient_salt: string }>();
  if (data?.patient_salt) return data.patient_salt;
  const salt = randomUUID();
  const { data: inserted, error } = await supabase
    .from("tenant_secrets")
    .insert({ tenant_id: tenantId, patient_salt: salt })
    .select("patient_salt")
    .single<{ patient_salt: string }>();
  if (error || !inserted) throw new Error(error?.message ?? "Could not create tenant salt.");
  return inserted.patient_salt;
}

async function getOrCreatePatient(
  supabase: SupabaseService,
  preloaded: PreloadedPatientData,
  tenantId: string,
  salt: string,
  identifier: string,
  firstSeen: string | null,
  aliases: string[] = [],
) {
  if (!identifier) throw new Error("patientIdentifier is required.");

  const identifiers = Array.from(new Set([identifier, ...aliases].map(normalizePatientIdentifier).filter(Boolean)));
  const hashes = identifiers.map((value) => patientHash(salt, value));
  const primaryHash = hashes[0];

  // Check preloaded aliases
  const aliasRows = hashes.map((h) => preloaded.aliasesByHash.get(h)).filter(Boolean) as PatientAliasRow[];
  if (aliasRows.some((row) => row.is_ambiguous)) {
    throw new Error("Patient identifier is ambiguous: this name maps to multiple client IDs.");
  }

  const aliasPatientIds = new Set(aliasRows.map((row) => row.patient_id));
  const aliasPatients = [...aliasPatientIds].map((id) => preloaded.patientsById.get(id)).filter(Boolean) as PatientLookup[];

  // Check preloaded patients by hash
  const legacyPatients = hashes.map((h) => preloaded.patientsByHash.get(h)).filter(Boolean) as PatientLookup[];

  if (hashes.length > 1 && aliasPatients.some((patient) => !hashes.includes(patient.external_hash))) {
    const ambiguousHashes = aliasRows.filter((row) => row.alias_hash !== primaryHash).map((row) => row.alias_hash);
    if (ambiguousHashes.length > 0) {
      await supabase.from("patient_identifier_aliases").update({ is_ambiguous: true }).eq("tenant_id", tenantId).in("alias_hash", ambiguousHashes);
      for (const h of ambiguousHashes) {
        const existing = preloaded.aliasesByHash.get(h);
        if (existing) preloaded.aliasesByHash.set(h, { ...existing, is_ambiguous: true });
      }
    }
    throw new Error("Patient identifier collision: this name maps to a different client ID. Resolve the duplicate before importing.");
  }

  const patientIds = new Set(aliasPatientIds);
  for (const patient of legacyPatients) {
    patientIds.add(patient.id);
  }
  if (patientIds.size > 1) {
    throw new Error("Patient identifier collision: this name maps to multiple client IDs. Resolve the duplicate before importing.");
  }

  let patientId = patientIds.values().next().value;
  if (!patientId) {
    const { data, error } = await supabase
      .from("patients")
      .insert({ tenant_id: tenantId, external_hash: primaryHash, first_seen: firstSeen })
      .select("id")
      .single<{ id: string }>();
    if (error || !data) throw new Error(error?.message ?? "Could not create patient.");
    patientId = data.id;
    const newPatient: PatientLookup = { id: patientId, external_hash: primaryHash, first_seen: firstSeen };
    preloaded.patientsByHash.set(primaryHash, newPatient);
    preloaded.patientsById.set(patientId, newPatient);
  } else if (firstSeen) {
    const existing = preloaded.patientsById.get(patientId);
    if (existing && (!existing.first_seen || firstSeen < existing.first_seen)) {
      await supabase.from("patients").update({ first_seen: firstSeen }).eq("id", patientId);
      existing.first_seen = firstSeen;
    }
  }

  const missingHashes = hashes.filter((hash) => !preloaded.aliasesByHash.has(hash));
  if (missingHashes.length > 0) {
    await supabase.from("patient_identifier_aliases").insert(
      missingHashes.map((aliasHash) => ({ tenant_id: tenantId, alias_hash: aliasHash, patient_id: patientId })),
    );
    for (const h of missingHashes) {
      preloaded.aliasesByHash.set(h, { alias_hash: h, patient_id: patientId, is_ambiguous: false });
    }
  }

  return patientId;
}

async function setPatientFirstSeenIfEarlier(supabase: SupabaseService, patientId: string, firstSeen: string) {
  const { data, error } = await supabase
    .from("patients")
    .select("first_seen")
    .eq("id", patientId)
    .single<{ first_seen: string | null }>();
  if (error) throw new Error(error.message);
  if (!data.first_seen || firstSeen < data.first_seen) {
    const { error: updateError } = await supabase.from("patients").update({ first_seen: firstSeen }).eq("id", patientId);
    if (updateError) throw new Error(updateError.message);
  }
}

function cachedPatient(
  cache: ImportCache,
  supabase: SupabaseService,
  tenantId: string,
  salt: string,
  identifier: string,
  firstSeen: string | null,
  aliases: string[] = [],
) {
  const normalizedIdentifiers = [identifier, ...aliases].map(normalizePatientIdentifier).filter(Boolean);
  const key = `${tenantId}\u0000${normalizedIdentifiers.join("\u0000")}`;
  const existing = cache.patients.get(key);
  if (existing) {
    if (firstSeen && (!existing.earliestFirstSeen || firstSeen < existing.earliestFirstSeen)) {
      existing.earliestFirstSeen = firstSeen;
      existing.value = existing.value.then(async (patientId) => {
        await setPatientFirstSeenIfEarlier(supabase, patientId, firstSeen);
        return patientId;
      });
    }
    return existing.value;
  }

  const entry: PatientCacheEntry = {
    earliestFirstSeen: firstSeen,
    value: getOrCreatePatient(supabase, cache.preloaded, tenantId, salt, identifier, firstSeen, aliases),
  };
  cache.patients.set(key, entry);
  void entry.value.catch(() => cache.patients.delete(key));
  return entry.value;
}

function isPatientIdentityConflict(error: unknown) {
  return error instanceof Error
    && (error.message.startsWith("Patient identifier is ambiguous:") || error.message.startsWith("Patient identifier collision:"));
}

async function findProvider(supabase: SupabaseService, tenantId: string, displayName: string) {
  if (!displayName) return null;
  const normalized = normalizeName(displayName);
  const { data, error } = await supabase.from("providers").select("id, name").eq("tenant_id", tenantId);
  if (error) throw new Error(error.message);
  const providers = (data ?? []) as { id: string; name: string }[];
  const exact = providers.find((provider) => normalizeName(provider.name) === normalized);
  if (exact) return exact.id;
  const fuzzy = providers.filter((provider) => normalized.length >= 5 && levenshtein(normalizeName(provider.name), normalized) <= 2);
  if (fuzzy.length === 1) return fuzzy[0].id;
  const { data: inserted, error: insertError } = await supabase
    .from("providers")
    .insert({ tenant_id: tenantId, name: displayName, role: "other", location_id: null })
    .select("id")
    .single<{ id: string }>();
  if (insertError || !inserted) throw new Error(insertError?.message ?? "Could not create provider.");
  return inserted.id;
}

async function serviceCatalogForRawName(supabase: SupabaseService, tenantId: string, rawName: string) {
  const { data } = await supabase
    .from("service_aliases")
    .select("service_catalog_id")
    .eq("tenant_id", tenantId)
    .eq("raw_name", rawName)
    .maybeSingle<{ service_catalog_id: string }>();
  return data?.service_catalog_id ?? null;
}

async function appointmentIdForExternalId(supabase: SupabaseService, tenantId: string, externalId: string) {
  if (!externalId) return null;
  const { data } = await supabase
    .from("appointments")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("external_id", externalId)
    .maybeSingle<{ id: string }>();
  return data?.id ?? null;
}

function validateRequired(row: RawRow, columnMap: ColumnMap, recordType: ImportRecordType) {
  for (const field of requiredFields[recordType]) {
    if (!get(row, columnMap, field)) {
      throw new Error(`${field} is required.`);
    }
  }
}

async function prepareAppointment(supabase: SupabaseService, cache: ImportCache, tenantId: string, importId: string, salt: string, row: SourceRow, columnMap: ColumnMap, templateId: CsvTemplateId, sourceRowNumber: number): Promise<PreparedEvent> {
  validateRequired(row, columnMap, "appointments");
  const scheduledAt = parseDate(get(row, columnMap, "scheduledAt"), "scheduledAt");
  const patientId = await cachedPatient(cache, supabase, tenantId, salt, get(row, columnMap, "patientIdentifier"), scheduledAt.slice(0, 10));
  const providerName = get(row, columnMap, "providerName");
  const providerId = await cachedValue(cache.providers, `${tenantId}\u0000${normalizeName(providerName)}`, () => findProvider(supabase, tenantId, providerName));
  const externalId = get(row, columnMap, "externalId") || null;
  return {
    externalId, sourceRowNumber, row,
    payload: {
      tenant_id: tenantId, patient_id: patientId, provider_id: providerId,
      external_id: externalId, scheduled_at: scheduledAt,
      duration_min: parseNumber(get(row, columnMap, "durationMin"), "durationMin"),
      status: canonicalStatus(get(row, columnMap, "status"), templateId, "appointments"),
      source: get(row, columnMap, "source") || null, import_id: importId,
    },
  };
}

async function prepareTransaction(supabase: SupabaseService, cache: ImportCache, tenantId: string, importId: string, salt: string, row: SourceRow, columnMap: ColumnMap, sourceRowNumber: number): Promise<PreparedEvent> {
  validateRequired(row, columnMap, "transactions");
  const occurredAt = parseDate(get(row, columnMap, "occurredAt"), "occurredAt");
  const patientIdentifier = get(row, columnMap, "patientIdentifier");
  const patientAliasIdentifier = get(row, columnMap, "patientAliasIdentifier");
  let patientId: string | null = null;
  if (patientIdentifier) {
    try {
      patientId = await cachedPatient(cache, supabase, tenantId, salt, patientIdentifier, occurredAt.slice(0, 10), [patientAliasIdentifier]);
    } catch (error) {
      if (!isPatientIdentityConflict(error)) throw error;
    }
  }
  const providerName = get(row, columnMap, "providerName");
  const providerId = await cachedValue(cache.providers, `${tenantId}\u0000${normalizeName(providerName)}`, () => findProvider(supabase, tenantId, providerName));
  const rawServiceName = get(row, columnMap, "rawServiceName");
  const serviceCatalogId = await cachedValue(cache.serviceCatalogs, `${tenantId}\u0000${rawServiceName}`, () => serviceCatalogForRawName(supabase, tenantId, rawServiceName));
  const appointmentExternalId = get(row, columnMap, "appointmentExternalId");
  const appointmentId = await cachedValue(cache.appointments, `${tenantId}\u0000${appointmentExternalId}`, () => appointmentIdForExternalId(supabase, tenantId, appointmentExternalId));
  const netAmount = parseNumber(get(row, columnMap, "netAmount"), "netAmount");
  if (netAmount === null) throw new Error("netAmount is required.");
  return {
    externalId: get(row, columnMap, "externalId") || null,
    sourceRowNumber, row,
    payload: {
      tenant_id: tenantId, appointment_id: appointmentId, patient_id: patientId,
      provider_id: providerId, occurred_at: occurredAt, raw_service_name: rawServiceName,
      service_catalog_id: serviceCatalogId, quantity: parseNumber(get(row, columnMap, "quantity"), "quantity"),
      gross_amount: parseNumber(get(row, columnMap, "grossAmount"), "grossAmount") ?? netAmount,
      discount_amount: parseNumber(get(row, columnMap, "discountAmount"), "discountAmount") ?? 0,
      net_amount: netAmount, sale_type: get(row, columnMap, "saleType") || null,
      line_item_type: get(row, columnMap, "lineItemType") || null, import_id: importId,
      external_id: get(row, columnMap, "externalId") || null,
    },
  };
}

async function prepareMembership(supabase: SupabaseService, cache: ImportCache, tenantId: string, importId: string, salt: string, row: SourceRow, columnMap: ColumnMap, templateId: CsvTemplateId, sourceRowNumber: number): Promise<PreparedEvent> {
  validateRequired(row, columnMap, "memberships");
  const startedAt = parseDateOnly(get(row, columnMap, "startedAt"), "startedAt");
  const patientId = await cachedPatient(cache, supabase, tenantId, salt, get(row, columnMap, "patientIdentifier"), startedAt);
  const mrrAmount = parseNumber(get(row, columnMap, "mrrAmount"), "mrrAmount") ?? 0;
  const endedAt = get(row, columnMap, "endedAt") ? parseDateOnly(get(row, columnMap, "endedAt"), "endedAt") : null;
  return {
    externalId: null, sourceRowNumber, row,
    payload: {
      tenant_id: tenantId, patient_id: patientId, plan_name: get(row, columnMap, "planName"),
      mrr_amount: mrrAmount, started_at: startedAt, ended_at: endedAt,
      status: canonicalStatus(get(row, columnMap, "status"), templateId, "memberships"),
    },
  };
}

const TABLE_FOR_RECORD_TYPE: Record<ImportRecordType, string> = {
  appointments: "appointments",
  transactions: "transaction_lines",
  memberships: "memberships",
};

const UPSERT_CONFLICT_KEY: Record<ImportRecordType, string> = {
  appointments: "tenant_id,external_id",
  transactions: "tenant_id,external_id",
  memberships: "",
};

async function bulkWriteEvents(
  supabase: SupabaseService,
  recordType: ImportRecordType,
  events: PreparedEvent[],
  columnMap: ColumnMap,
): Promise<{ ok: number; errors: Array<{ row_number: number; raw: Record<string, string>; error: string }> }> {
  if (events.length === 0) return { ok: 0, errors: [] };
  const table = TABLE_FOR_RECORD_TYPE[recordType];
  const conflictKey = UPSERT_CONFLICT_KEY[recordType];
  const upsertable = conflictKey ? events.filter((e) => e.externalId) : [];
  const insertOnly = conflictKey ? events.filter((e) => !e.externalId) : events;
  const errors: Array<{ row_number: number; raw: Record<string, string>; error: string }> = [];
  let ok = 0;

  if (upsertable.length > 0) {
    const { error } = await supabase.from(table).upsert(upsertable.map((e) => e.payload), { onConflict: conflictKey });
    if (error) {
      for (const event of upsertable) {
        const { error: rowError } = await supabase.from(table).upsert(event.payload, { onConflict: conflictKey });
        if (rowError) errors.push({ row_number: event.sourceRowNumber, raw: sanitize(event.row, columnMap), error: rowError.message });
        else ok += 1;
      }
    } else {
      ok += upsertable.length;
    }
  }

  if (insertOnly.length > 0) {
    const { error } = await supabase.from(table).insert(insertOnly.map((e) => e.payload));
    if (error) {
      for (const event of insertOnly) {
        const { error: rowError } = await supabase.from(table).insert(event.payload);
        if (rowError) errors.push({ row_number: event.sourceRowNumber, raw: sanitize(event.row, columnMap), error: rowError.message });
        else ok += 1;
      }
    } else {
      ok += insertOnly.length;
    }
  }

  return { ok, errors };
}

export async function ingestCsv(input: IngestCsvInput): Promise<IngestCsvResult> {
  const supabase = createServiceClient();
  const template = getTemplate(input.templateId);
  const parsed = Papa.parse<RawRow>(input.csvText, { header: true, skipEmptyLines: true, transformHeader: (header) => header.trim() });
  let rows: SourceRow[] = parsed.data
    .filter((row) => Object.values(row).some((value) => String(value ?? "").trim()))
    .map((row, index) => Object.assign(row, { [SOURCE_ROW_NUMBER]: index + 2 }));

  // Apply template-specific preprocessing (date combining, column coalescing, summary row filtering)
  if (template.preprocess) {
    rows = template.preprocess(rows, input.recordType) as SourceRow[];
  }

  // Resolve column map: derive headers from preprocessed rows (includes synthetic columns from preprocess)
  const headers = rows.length > 0
    ? Array.from(new Set(rows.flatMap((row) => Object.keys(row))))
    : (parsed.meta.fields ?? []);
  const autoResolved = resolveColumnMap(headers, template.columnMaps[input.recordType]);
  const columnMap: ColumnMap = { ...autoResolved, ...input.columnMap };
  const importLog = await supabase
    .from("import_logs")
    .insert({
      tenant_id: input.tenantId,
      filename: input.filename,
      template: input.templateId,
      rows_total: rows.length,
      rows_ok: 0,
      rows_error: 0,
      operator_id: input.operatorId,
      status: "processing",
    })
    .select("id")
    .single<{ id: string }>();
  if (importLog.error || !importLog.data) throw new Error(importLog.error?.message ?? "Could not create import log.");
  const importId = importLog.data.id;

  try {
    if (parsed.errors.length) {
      throw new Error(parsed.errors[0].message);
    }
    validateMappedHeaders(columnMap);
    const missingRequiredFields = missingRequiredFieldMappings(headers, columnMap, input.recordType);
    if (missingRequiredFields.length > 0) {
      const compatibleTypes = compatibleRecordTypes(headers, template).filter((recordType) => recordType !== input.recordType);
      const suggestion = compatibleTypes.length === 1
        ? ` This CSV appears compatible with ${compatibleTypes[0]}. Choose that record type and try again.`
        : "";
      throw new Error(`This CSV cannot be imported as ${input.recordType}: required fields are not mapped: ${missingRequiredFields.join(", ")}.${suggestion}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await supabase.from("import_logs").update({ status: "failed", rows_error: rows.length, finished_at: new Date().toISOString() }).eq("id", importId);
    return { importId, rowsTotal: rows.length, rowsOk: 0, rowsError: rows.length, status: "failed", error: message };
  }

  const [saltResult, existingAliases, existingPatients] = await Promise.all([
    getOrCreateSalt(supabase, input.tenantId),
    supabase.from("patient_identifier_aliases").select("alias_hash, patient_id, is_ambiguous").eq("tenant_id", input.tenantId).returns<PatientAliasRow[]>(),
    supabase.from("patients").select("id, external_hash, first_seen").eq("tenant_id", input.tenantId).returns<PatientLookup[]>(),
  ]);
  const salt = saltResult;
  const cache: ImportCache = {
    preloaded: {
      aliasesByHash: new Map((existingAliases.data ?? []).map((row) => [row.alias_hash, row])),
      patientsByHash: new Map((existingPatients.data ?? []).map((row) => [row.external_hash, row])),
      patientsById: new Map((existingPatients.data ?? []).map((row) => [row.id, row])),
    },
    appointments: new Map(),
    patients: new Map(),
    providers: new Map(),
    serviceCatalogs: new Map(),
  };

  // Phase 1: Prepare all event payloads (identity resolution, validation) in bounded parallel batches
  const prepared: PreparedEvent[] = [];
  const prepErrors: Array<{ row_number: number; raw: Record<string, string>; error: string }> = [];

  for (let start = 0; start < rows.length; start += IMPORT_BATCH_SIZE) {
    const batch = rows.slice(start, start + IMPORT_BATCH_SIZE);
    const results = await Promise.allSettled(
      batch.map((row) => {
        if (input.recordType === "appointments") {
          return prepareAppointment(supabase, cache, input.tenantId, importId, salt, row, columnMap, input.templateId, row[SOURCE_ROW_NUMBER]);
        } else if (input.recordType === "transactions") {
          return prepareTransaction(supabase, cache, input.tenantId, importId, salt, row, columnMap, row[SOURCE_ROW_NUMBER]);
        } else {
          return prepareMembership(supabase, cache, input.tenantId, importId, salt, row, columnMap, input.templateId, row[SOURCE_ROW_NUMBER]);
        }
      }),
    );
    for (let i = 0; i < results.length; i += 1) {
      const result = results[i];
      if (result.status === "fulfilled") {
        prepared.push(result.value);
      } else {
        prepErrors.push({
          row_number: batch[i][SOURCE_ROW_NUMBER],
          raw: sanitize(batch[i], columnMap),
          error: result.reason instanceof Error ? result.reason.message : String(result.reason),
        });
      }
    }
  }

  // Phase 2: Bulk write prepared events in database chunks
  let rowsOk = 0;
  let rowsError = prepErrors.length;
  const allErrors = [...prepErrors];

  for (let start = 0; start < prepared.length; start += EVENT_WRITE_CHUNK_SIZE) {
    const chunk = prepared.slice(start, start + EVENT_WRITE_CHUNK_SIZE);
    const result = await bulkWriteEvents(supabase, input.recordType, chunk, columnMap);
    rowsOk += result.ok;
    rowsError += result.errors.length;
    allErrors.push(...result.errors);
    await supabase.from("import_logs").update({ rows_ok: rowsOk, rows_error: rowsError }).eq("id", importId);
  }

  // Persist any row-level errors
  if (allErrors.length > 0) {
    for (let start = 0; start < allErrors.length; start += EVENT_WRITE_CHUNK_SIZE) {
      const chunk = allErrors.slice(start, start + EVENT_WRITE_CHUNK_SIZE).map((e) => ({ import_id: importId, ...e }));
      await supabase.from("import_errors").insert(chunk);
    }
  }

  await supabase.from("import_logs").update({
    rows_total: rows.length,
    rows_ok: rowsOk,
    rows_error: rowsError,
    status: "complete",
    finished_at: new Date().toISOString(),
  }).eq("id", importId);

  if (rowsOk > 0) {
    const rollups = await supabase.rpc("recompute_rollups", { p_tenant_id: input.tenantId });
    if (rollups.error) throw new Error(rollups.error.message);
    const recoveredErrors = await supabase.rpc("resolve_recovered_import_errors", { p_tenant_id: input.tenantId });
    if (recoveredErrors.error) throw new Error(recoveredErrors.error.message);
  }

  return { importId, rowsTotal: rows.length, rowsOk, rowsError, status: "complete" };
}
