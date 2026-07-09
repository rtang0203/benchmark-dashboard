import { createHash, randomUUID } from "crypto";
import Papa from "papaparse";
import { createServiceClient } from "@/lib/supabase/service";
import { validateMappedHeaders } from "@/lib/import/pii";
import { getTemplate, requiredFields, type ColumnMap, type CsvTemplateId, type ImportRecordType } from "@/lib/import/templates";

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

type SupabaseService = ReturnType<typeof createServiceClient>;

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
    if (header) {
      clean[field] = String(row[header] ?? "").trim();
    }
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

async function getOrCreatePatient(supabase: SupabaseService, tenantId: string, salt: string, identifier: string, firstSeen: string | null) {
  if (!identifier) throw new Error("patientIdentifier is required.");
  const externalHash = patientHash(salt, identifier);
  const { data: existing, error: selectError } = await supabase
    .from("patients")
    .select("id, first_seen")
    .eq("tenant_id", tenantId)
    .eq("external_hash", externalHash)
    .maybeSingle<{ id: string; first_seen: string | null }>();
  if (selectError) throw new Error(selectError.message);
  if (existing) {
    if (firstSeen && (!existing.first_seen || firstSeen < existing.first_seen)) {
      await supabase.from("patients").update({ first_seen: firstSeen }).eq("id", existing.id);
    }
    return existing.id;
  }
  const { data, error } = await supabase
    .from("patients")
    .insert({ tenant_id: tenantId, external_hash: externalHash, first_seen: firstSeen })
    .select("id")
    .single<{ id: string }>();
  if (error || !data) throw new Error(error?.message ?? "Could not create patient.");
  return data.id;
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

async function ingestAppointment(supabase: SupabaseService, tenantId: string, importId: string, salt: string, row: RawRow, columnMap: ColumnMap, templateId: CsvTemplateId) {
  validateRequired(row, columnMap, "appointments");
  const scheduledAt = parseDate(get(row, columnMap, "scheduledAt"), "scheduledAt");
  const patientId = await getOrCreatePatient(supabase, tenantId, salt, get(row, columnMap, "patientIdentifier"), scheduledAt.slice(0, 10));
  const providerId = await findProvider(supabase, tenantId, get(row, columnMap, "providerName"));
  const externalId = get(row, columnMap, "externalId") || null;
  const payload = {
    tenant_id: tenantId,
    patient_id: patientId,
    provider_id: providerId,
    external_id: externalId,
    scheduled_at: scheduledAt,
    duration_min: parseNumber(get(row, columnMap, "durationMin"), "durationMin"),
    status: canonicalStatus(get(row, columnMap, "status"), templateId, "appointments"),
    source: get(row, columnMap, "source") || null,
    import_id: importId,
  };
  const query = supabase.from("appointments");
  const { error } = externalId
    ? await query.upsert(payload, { onConflict: "tenant_id,external_id" })
    : await query.insert(payload);
  if (error) throw new Error(error.message);
}

async function ingestTransaction(supabase: SupabaseService, tenantId: string, importId: string, salt: string, row: RawRow, columnMap: ColumnMap) {
  validateRequired(row, columnMap, "transactions");
  const occurredAt = parseDate(get(row, columnMap, "occurredAt"), "occurredAt");
  const patientId = await getOrCreatePatient(supabase, tenantId, salt, get(row, columnMap, "patientIdentifier"), occurredAt.slice(0, 10));
  const providerId = await findProvider(supabase, tenantId, get(row, columnMap, "providerName"));
  const rawServiceName = get(row, columnMap, "rawServiceName");
  const serviceCatalogId = await serviceCatalogForRawName(supabase, tenantId, rawServiceName);
  const appointmentId = await appointmentIdForExternalId(supabase, tenantId, get(row, columnMap, "appointmentExternalId"));
  const netAmount = parseNumber(get(row, columnMap, "netAmount"), "netAmount");
  if (netAmount === null) throw new Error("netAmount is required.");
  const grossAmount = parseNumber(get(row, columnMap, "grossAmount"), "grossAmount") ?? netAmount;
  const discountAmount = parseNumber(get(row, columnMap, "discountAmount"), "discountAmount") ?? 0;
  const externalId = get(row, columnMap, "externalId") || null;
  const payload = {
    tenant_id: tenantId,
    appointment_id: appointmentId,
    patient_id: patientId,
    provider_id: providerId,
    occurred_at: occurredAt,
    raw_service_name: rawServiceName,
    service_catalog_id: serviceCatalogId,
    quantity: parseNumber(get(row, columnMap, "quantity"), "quantity"),
    gross_amount: grossAmount,
    discount_amount: discountAmount,
    net_amount: netAmount,
    import_id: importId,
    external_id: externalId,
  };
  const query = supabase.from("transaction_lines");
  const { error } = externalId
    ? await query.upsert(payload, { onConflict: "tenant_id,external_id" })
    : await query.insert(payload);
  if (error) throw new Error(error.message);
}

async function ingestMembership(supabase: SupabaseService, tenantId: string, importId: string, salt: string, row: RawRow, columnMap: ColumnMap, templateId: CsvTemplateId) {
  validateRequired(row, columnMap, "memberships");
  const startedAt = parseDateOnly(get(row, columnMap, "startedAt"), "startedAt");
  const patientId = await getOrCreatePatient(supabase, tenantId, salt, get(row, columnMap, "patientIdentifier"), startedAt);
  const mrrAmount = parseNumber(get(row, columnMap, "mrrAmount"), "mrrAmount");
  if (mrrAmount === null) throw new Error("mrrAmount is required.");
  const endedAt = get(row, columnMap, "endedAt") ? parseDateOnly(get(row, columnMap, "endedAt"), "endedAt") : null;
  const { error } = await supabase.from("memberships").insert({
    tenant_id: tenantId,
    patient_id: patientId,
    plan_name: get(row, columnMap, "planName"),
    mrr_amount: mrrAmount,
    started_at: startedAt,
    ended_at: endedAt,
    status: canonicalStatus(get(row, columnMap, "status"), templateId, "memberships"),
  });
  if (error) throw new Error(error.message);
}

export async function ingestCsv(input: IngestCsvInput): Promise<IngestCsvResult> {
  const supabase = createServiceClient();
  const parsed = Papa.parse<RawRow>(input.csvText, { header: true, skipEmptyLines: true, transformHeader: (header) => header.trim() });
  const rows = parsed.data.filter((row) => Object.values(row).some((value) => String(value ?? "").trim()));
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
    validateMappedHeaders(input.columnMap);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await supabase.from("import_logs").update({ status: "failed", rows_error: rows.length, finished_at: new Date().toISOString() }).eq("id", importId);
    return { importId, rowsTotal: rows.length, rowsOk: 0, rowsError: rows.length, status: "failed", error: message };
  }

  const salt = await getOrCreateSalt(supabase, input.tenantId);
  let rowsOk = 0;
  let rowsError = 0;

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    try {
      if (input.recordType === "appointments") {
        await ingestAppointment(supabase, input.tenantId, importId, salt, row, input.columnMap, input.templateId);
      } else if (input.recordType === "transactions") {
        await ingestTransaction(supabase, input.tenantId, importId, salt, row, input.columnMap);
      } else {
        await ingestMembership(supabase, input.tenantId, importId, salt, row, input.columnMap, input.templateId);
      }
      rowsOk += 1;
    } catch (error) {
      rowsError += 1;
      await supabase.from("import_errors").insert({
        import_id: importId,
        row_number: index + 2,
        raw: sanitize(row, input.columnMap),
        error: error instanceof Error ? error.message : String(error),
      });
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
    const { error } = await supabase.rpc("recompute_rollups", { p_tenant_id: input.tenantId });
    if (error) throw new Error(error.message);
  }

  return { importId, rowsTotal: rows.length, rowsOk, rowsError, status: "complete" };
}
