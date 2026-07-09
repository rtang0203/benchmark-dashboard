export type ImportRecordType = "appointments" | "transactions" | "memberships";
export type CsvTemplateId = "boulevard" | "generic";

export type TargetField =
  | "patientIdentifier"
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
  | "planName"
  | "mrrAmount"
  | "startedAt"
  | "endedAt";

export type ColumnMap = Partial<Record<TargetField, string>>;

export interface CsvTemplate {
  id: CsvTemplateId;
  label: string;
  columnMaps: Record<ImportRecordType, ColumnMap>;
  statusMap: Record<string, string>;
}

export const requiredFields: Record<ImportRecordType, TargetField[]> = {
  appointments: ["patientIdentifier", "scheduledAt", "status", "providerName", "rawServiceName"],
  transactions: ["patientIdentifier", "occurredAt", "rawServiceName", "netAmount"],
  memberships: ["patientIdentifier", "planName", "mrrAmount", "startedAt", "status"],
};

export const templates: Record<CsvTemplateId, CsvTemplate> = {
  generic: {
    id: "generic",
    label: "Generic",
    columnMaps: {
      appointments: {},
      transactions: {},
      memberships: {},
    },
    statusMap: {},
  },
  boulevard: {
    id: "boulevard",
    label: "Boulevard",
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
  },
};

export function getTemplate(id: string): CsvTemplate {
  return templates[id as CsvTemplateId] ?? templates.generic;
}
