import type { ColumnMap, TargetField } from "@/lib/import/templates";

export const PII_PATTERNS = [
  /patient.*name/i,
  /client.*name/i,
  /customer.*name/i,
  /\bfirst\b/i,
  /\blast\b/i,
  /email/i,
  /phone/i,
  /\bdob\b/i,
  /birthdate/i,
  /birth date/i,
  /address/i,
];

const allowedNameHeaders: Record<string, true> = { "provider name": true, "staff name": true, "service name": true, "item name": true, "plan name": true, "location name": true, "membership name": true, "retail product name": true, "package name": true, "memberships membership_plan_name": true, "staff seller": true, "staff role_name": true };

export function normalizeHeader(header: string) {
  return header.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

export function isPiiHeader(header: string) {
  const normalized = normalizeHeader(header);
  if (normalized in allowedNameHeaders) {
    return false;
  }
  return PII_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function piiErrorForHeader(header: string) {
  return `PII column "${header}" cannot be imported. Map a non-PII patient identifier instead.`;
}

/** Fields whose mapped values are hashed before storage, so PII is acceptable. */
const PII_EXEMPT_FIELDS: ReadonlySet<TargetField> = new Set(["patientIdentifier", "patientAliasIdentifier"]);

export function validateMappedHeaders(columnMap: ColumnMap) {
  for (const [field, header] of Object.entries(columnMap)) {
    if (!header) continue;
    if (PII_EXEMPT_FIELDS.has(field as TargetField)) continue;
    if (isPiiHeader(header)) {
      throw new Error(piiErrorForHeader(header));
    }
  }
}
