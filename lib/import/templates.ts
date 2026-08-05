export type ImportRecordType = "appointments" | "transactions" | "memberships";
export type CsvTemplateId = "boulevard" | "generic";

export type TargetField =
  | "patientIdentifier"
  | "patientAliasIdentifier"
  | "scheduledAt"
  | "status"
  | "providerName"
  | "rawServiceName"
  | "source"
  | "durationMin"
  | "externalId"
  | "occurredAt"
  | "netAmount"
  | "grossAmount"
  | "discountAmount"
  | "quantity"
  | "appointmentExternalId"
  | "saleType"
  | "lineItemType"
  | "planName"
  | "mrrAmount"
  | "startedAt"
  | "endedAt";

/** Resolved map: one header string per target field. */
export type ColumnMap = Partial<Record<TargetField, string>>;

/** Flexible map: each target field can list multiple candidate header names (first match wins). */
export type FlexColumnMap = Partial<Record<TargetField, string | string[]>>;

type RawRow = Record<string, string>;

export interface CsvTemplate {
  id: CsvTemplateId;
  label: string;
  /** Flexible column maps — values can be a string or string[] of aliases. */
  columnMaps: Record<ImportRecordType, FlexColumnMap>;
  statusMap: Record<string, string>;
  /**
   * Pre-process rows before ingestion. Use for:
   *  - combining split columns (date + time)
   *  - coalescing multiple name columns into one
   *  - filtering summary/subtotal rows
   * Mutates rows in place and returns the filtered set.
   */
  preprocess?: (rows: RawRow[], recordType: ImportRecordType) => RawRow[];
}

export const requiredFields: Record<ImportRecordType, TargetField[]> = {
  appointments: ["patientIdentifier", "scheduledAt", "status"],
  transactions: ["occurredAt", "rawServiceName", "netAmount"],
  memberships: ["patientIdentifier", "planName", "startedAt", "status"],
};

// ---------------------------------------------------------------------------
// Column resolution — match CSV headers to template fields
// ---------------------------------------------------------------------------

function normalizeForMatch(header: string): string {
  return header.trim().toLowerCase().replace(/[_\-\s]+/g, "");
}

/**
 * Resolve a FlexColumnMap against actual CSV headers.
 * For each target field, tries candidates in order:
 *   1. Exact match
 *   2. Case-insensitive match
 *   3. Normalized match (strip separators)
 * Returns a concrete ColumnMap with single-string values.
 */
export function resolveColumnMap(
  headers: string[],
  flexMap: FlexColumnMap,
): ColumnMap {
  const resolved: ColumnMap = {};
  const headerSet = new Set(headers);
  const lowerMap = new Map(headers.map((h) => [h.toLowerCase(), h]));
  const normMap = new Map(headers.map((h) => [normalizeForMatch(h), h]));

  for (const [field, candidates] of Object.entries(flexMap)) {
    const list = Array.isArray(candidates) ? candidates : candidates ? [candidates] : [];
    let matched: string | undefined;
    for (const candidate of list) {
      if (headerSet.has(candidate)) {
        matched = candidate;
        break;
      }
      const byLower = lowerMap.get(candidate.toLowerCase());
      if (byLower) {
        matched = byLower;
        break;
      }
      const byNorm = normMap.get(normalizeForMatch(candidate));
      if (byNorm) {
        matched = byNorm;
        break;
      }
    }
    if (matched) {
      resolved[field as TargetField] = matched;
    }
  }
  return resolved;
}

export function missingRequiredFieldMappings(
  headers: string[],
  columnMap: ColumnMap,
  recordType: ImportRecordType,
): TargetField[] {
  const availableHeaders = new Set(headers);
  return requiredFields[recordType].filter((field) => {
    const header = columnMap[field];
    return !header || !availableHeaders.has(header);
  });
}

export function compatibleRecordTypes(headers: string[], template: CsvTemplate): ImportRecordType[] {
  return (Object.keys(requiredFields) as ImportRecordType[]).filter((recordType) => {
    const columnMap = resolveColumnMap(headers, template.columnMaps[recordType]);
    return missingRequiredFieldMappings(headers, columnMap, recordType).length === 0;
  });
}

// ---------------------------------------------------------------------------
// Boulevard pre-processing helpers
// ---------------------------------------------------------------------------

function parseTimeToMinutes(time: string): number | null {
  // Handles "11:00:00 AM", "1:30:00 PM", "13:30:00", etc.
  const match = time.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!match) return null;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const ampm = match[4]?.toUpperCase();
  if (ampm === "PM" && hours < 12) hours += 12;
  if (ampm === "AM" && hours === 12) hours = 0;
  return hours * 60 + minutes;
}

function coalesceTransactionRawServiceName(row: RawRow): void {
  row["Item Name"] =
    (row["Item Name"] ?? "").trim() ||
    (row["Service Name"] ?? "").trim() ||
    (row["Retail Product Name"] ?? "").trim() ||
    (row["Membership Name"] ?? "").trim() ||
    (row["Package Name"] ?? "").trim() ||
    (row["Line Item Type"] ?? "").trim() ||
    "Other";
}

function genericPreprocess(rows: RawRow[], recordType: ImportRecordType): RawRow[] {
  if (recordType === "transactions") {
    for (const row of rows) coalesceTransactionRawServiceName(row);
  }
  return rows;
}

function boulevardPreprocess(rows: RawRow[], recordType: ImportRecordType): RawRow[] {
  const filtered: RawRow[] = [];

  for (const row of rows) {
    // Skip summary/subtotal rows — Boulevard exports include "All" aggregate rows
    const firstValue = Object.values(row)[0]?.trim();
    if (!firstValue || firstValue.toLowerCase() === "all") continue;

    if (recordType === "appointments") {
      // Combine "Start On" (date) + "Start At" (time) → synthetic "Appointment Start"
      const startOn = (row["Start On"] ?? "").trim();
      const startAt = (row["Start At"] ?? "").trim();
      if (startOn && startAt) {
        row["Appointment Start"] = `${startOn} ${startAt}`;
      } else if (startOn) {
        row["Appointment Start"] = startOn;
      }

      // Compute "Duration Minutes" from "Start At" / "End At"
      const endAt = (row["End At"] ?? "").trim();
      if (startAt && endAt) {
        const startMin = parseTimeToMinutes(startAt);
        const endMin = parseTimeToMinutes(endAt);
        if (startMin !== null && endMin !== null && endMin > startMin) {
          row["Duration Minutes"] = String(endMin - startMin);
        }
      }
    }

    if (recordType === "transactions") {
      coalesceTransactionRawServiceName(row);
    }

    if (recordType === "memberships" && "Memberships membership_id" in row) {
      // Current Boulevard exports include plan-level subtotal rows where membership_id is "All" or empty.
      const memberId = (row["Memberships membership_id"] ?? "").trim();
      if (!memberId || memberId.toLowerCase() === "all") continue;
    }

    filtered.push(row);
  }

  return filtered;
}

// ---------------------------------------------------------------------------
// Template definitions
// ---------------------------------------------------------------------------

export const templates: Record<CsvTemplateId, CsvTemplate> = {
  generic: {
    id: "generic",
    label: "Generic",
    columnMaps: {
      appointments: {
        patientIdentifier: "Client ID",
        scheduledAt: "Appointment Start",
        status: "Status",
        providerName: "Staff Name",
        rawServiceName: "Service Name",
        source: "Source",
        durationMin: "Duration Minutes",
        externalId: "Appointment ID",
      },
      transactions: {
        patientIdentifier: "Client ID",
        occurredAt: "Sale Date",
        rawServiceName: "Item Name",
        netAmount: "Net Amount",
        grossAmount: "Gross Amount",
        discountAmount: "Discount Amount",
        quantity: "Quantity",
        providerName: "Staff Name",
        appointmentExternalId: "Appointment ID",
        saleType: "Sale Type",
        lineItemType: "Line Item Type",
        externalId: "Line ID",
      },
      memberships: {
        patientIdentifier: "Client ID",
        planName: "Plan Name",
        mrrAmount: "MRR Amount",
        startedAt: "Start Date",
        status: "Status",
        endedAt: "End Date",
      },
    },
    statusMap: {
      completed: "completed",
      complete: "completed",
      booked: "booked",
      scheduled: "booked",
      no_show: "no_show",
      "no show": "no_show",
      cancelled: "cancelled",
      canceled: "cancelled",
      active: "active",
      paused: "paused",
      cancelled_member: "cancelled",
    },
    preprocess: genericPreprocess,
  },
  boulevard: {
    id: "boulevard",
    label: "Boulevard",
    columnMaps: {
      appointments: {
        patientIdentifier: ["Client Id", "Client ID"],
        scheduledAt: ["Appointment Start", "Start On"],   // "Appointment Start" is synthetic from preprocess
        status: ["Appointment State", "Status"],
        providerName: ["Staff Id", "Staff Name"],         // Boulevard exports UUID; falls back to name
        rawServiceName: ["Service Id", "Service Name"],   // Boulevard exports UUID; falls back to name
        source: "Source",
        durationMin: ["Duration Minutes"],                // synthetic from preprocess
        externalId: ["Appointment Id", "Appointment ID", "AppointmentServiceRecord id"],
      },
      transactions: {
        patientIdentifier: ["Client Id", "Client ID", "Client Name"],
        patientAliasIdentifier: "Client Name",
        occurredAt: ["Sale Date"],
        rawServiceName: ["Item Name", "Service Name"],    // "Item Name" is synthetic from preprocess
        netAmount: ["Net Sales", "Net Amount"],
        grossAmount: ["Gross Sales", "Gross Amount"],
        discountAmount: ["Discount Amount"],
        quantity: ["Quantity"],
        providerName: ["Staff Name"],
        appointmentExternalId: ["Appointment ID", "Appointment Id"],
        externalId: ["Sale id", "Line ID"],
        saleType: ["Sale Type"],
        lineItemType: ["Line Item Type"],
      },
      memberships: {
        patientIdentifier: ["Client Name", "Client Id", "Client ID"],
        planName: ["Memberships membership_plan_name", "Plan Name"],
        mrrAmount: ["MRR Amount"],
        startedAt: ["Date Sold", "Start Date"],
        status: ["Membership Status", "Status"],
        endedAt: ["End Date"],
      },
    },
    statusMap: {
      completed: "completed",
      complete: "completed",
      final: "completed",
      booked: "booked",
      scheduled: "booked",
      no_show: "no_show",
      "no show": "no_show",
      cancelled: "cancelled",
      canceled: "cancelled",
      active: "active",
      paused: "paused",
      past_due: "paused",
      cancelled_member: "cancelled",
    },
    preprocess: boulevardPreprocess,
  },
};

export function getTemplate(id: string): CsvTemplate {
  const template = templates[id as CsvTemplateId];
  if (!template) throw new Error(`Unknown template: ${id}`);
  return template;
}
