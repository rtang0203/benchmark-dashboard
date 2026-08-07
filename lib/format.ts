export const formatCurrency = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

export const formatNumber = (n: number) =>
  new Intl.NumberFormat("en-US").format(n);

export const formatPercent = (n: number, withSign = false) =>
  `${withSign && n > 0 ? "+" : ""}${n.toFixed(1)}%`;

export const formatRatio = (n: number) => `${n.toFixed(1)}x`;

const FULL_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const MONTH_DAY_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const parseIsoDate = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);

export const formatDate = (iso: string) => FULL_DATE_FORMATTER.format(parseIsoDate(iso));

export const formatDateRange = (startIso: string, endIso: string) => {
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);

  if (start.getUTCFullYear() === end.getUTCFullYear()) {
    if (start.getUTCMonth() === end.getUTCMonth()) {
      return `${MONTH_DAY_FORMATTER.format(start)} to ${end.getUTCDate()}, ${end.getUTCFullYear()}`;
    }
    return `${MONTH_DAY_FORMATTER.format(start)} to ${FULL_DATE_FORMATTER.format(end)}`;
  }

  return `${FULL_DATE_FORMATTER.format(start)} to ${FULL_DATE_FORMATTER.format(end)}`;
};
