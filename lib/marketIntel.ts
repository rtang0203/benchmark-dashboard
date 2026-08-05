import classificationRulesValue from "./marketIntelClassificationRules.json";

export type MarketClassificationRule = {
  target: string;
  required: readonly string[];
  excluded: readonly string[];
};

export type MarketKeywordClassification =
  | { status: "matched"; targetCatalogName: string }
  | { status: "unmatched" }
  | { status: "ambiguous"; targetCatalogNames: string[] };

export type MarketClassificationCatalogRow = {
  id: string;
  name: string;
  category: string;
};

export function normalizeMarketOfferingName(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeMarketClassificationName(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9_]+/g, " ")
    .trim();
}

function validPhraseArray(value: unknown, allowEmpty: boolean): value is string[] {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) return false;
  const phrases = value as unknown[];
  return phrases.every(
    (phrase) =>
      typeof phrase === "string" &&
      phrase.length > 0 &&
      phrase.trim() === phrase &&
      normalizeMarketClassificationName(phrase) === phrase,
  ) && new Set(phrases).size === phrases.length;
}

export function validateMarketClassificationRules(value: unknown): readonly MarketClassificationRule[] {
  if (!Array.isArray(value)) throw new Error("Market classification rules must be an array.");

  const rules: MarketClassificationRule[] = [];
  const triples = new Set<string>();
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error("Each market classification rule must be an object.");
    }
    const record = entry as Record<string, unknown>;
    if (Object.keys(record).sort().join(",") !== "excluded,required,target") {
      throw new Error("Market classification rules must contain only target, required, and excluded.");
    }
    if (
      typeof record.target !== "string" ||
      record.target.length === 0 ||
      record.target.trim() !== record.target ||
      !validPhraseArray(record.required, false) ||
      !validPhraseArray(record.excluded, true)
    ) {
      throw new Error("Market classification rule values are invalid.");
    }
    const required = [...record.required];
    const excluded = [...record.excluded];
    const triple = JSON.stringify([record.target, [...required].sort(), [...excluded].sort()]);
    if (triples.has(triple)) throw new Error(`Duplicate market classification rule: ${record.target}`);
    triples.add(triple);
    rules.push({ target: record.target, required, excluded });
  }
  return rules;
}

const classificationRules = validateMarketClassificationRules(classificationRulesValue);

function containsClassificationPhrase(paddedName: string, phrase: string): boolean {
  return paddedName.includes(` ${phrase} `);
}

export function classifyMarketOfferingKeywords(value: string): MarketKeywordClassification {
  const paddedName = ` ${normalizeMarketClassificationName(value)} `;
  const targets = new Set<string>();
  for (const rule of classificationRules) {
    if (
      rule.required.every((phrase) => containsClassificationPhrase(paddedName, phrase)) &&
      !rule.excluded.some((phrase) => containsClassificationPhrase(paddedName, phrase))
    ) {
      targets.add(rule.target);
    }
  }
  if (targets.size === 0) return { status: "unmatched" };
  if (targets.size === 1) return { status: "matched", targetCatalogName: [...targets][0] };
  return { status: "ambiguous", targetCatalogNames: [...targets].sort() };
}

export function buildMarketClassificationCatalog(
  catalog: readonly MarketClassificationCatalogRow[],
): ReadonlyMap<string, MarketClassificationCatalogRow> {
  const catalogByName = new Map<string, MarketClassificationCatalogRow>();
  for (const row of catalog) {
    const normalizedName = normalizeMarketClassificationName(row.name);
    if (catalogByName.has(normalizedName)) {
      throw new Error(`Market classification target is missing or duplicated in the active catalog: ${row.name}`);
    }
    catalogByName.set(normalizedName, row);
  }
  for (const target of new Set(classificationRules.map((rule) => rule.target))) {
    if (!catalogByName.has(normalizeMarketClassificationName(target))) {
      throw new Error(`Market classification target is missing or duplicated in the active catalog: ${target}`);
    }
  }
  return catalogByName;
}

export function resolveMarketOfferingKeywordCatalog(
  value: string,
  catalogByName: ReadonlyMap<string, MarketClassificationCatalogRow>,
): MarketClassificationCatalogRow | null {
  const classification = classifyMarketOfferingKeywords(value);
  if (classification.status !== "matched") return null;
  const catalog = catalogByName.get(normalizeMarketClassificationName(classification.targetCatalogName));
  if (!catalog) {
    throw new Error(
      `Market classification target is missing or duplicated in the active catalog: ${classification.targetCatalogName}`,
    );
  }
  return catalog;
}
