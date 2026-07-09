import type { ColumnMap } from "@/lib/import/templates";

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

const allowedNameHeaders = new Set(["provider name", "staff name", "service name", "item name", "plan name"]);

export function normalizeHeader(header: string) {
  return header.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

export function isPiiHeader(header: string) {
  const normalized = normalizeHeader(header);
  if (allowedNameHeaders.has(normalized)) {
    return false;
  }
  return PII_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function piiErrorForHeader(header: string) {
  return `PII column "${header}" cannot be imported. Map a non-PII patient identifier instead.`;
}

export function validateMappedHeaders(columnMap: ColumnMap) {
  for (const header of Object.values(columnMap)) {
    if (header && isPiiHeader(header)) {
      throw new Error(piiErrorForHeader(header));
    }
  }
}
