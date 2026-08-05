export const serviceCategoryLabels: Record<string, string> = {
  tox: "Neuromodulators",
  filler: "Fillers",
  biostimulator: "Biostimulators",
  laser: "Laser & Energy",
  skin: "Skin & Facial",
  wellness: "Wellness & Weight Management",
  spa: "Spa Services",
  regenerative: "Regenerative Treatments",
  membership: "Memberships",
  package: "Packages",
  retail: "Retail",
  gift_card: "Gift Cards",
  account_credit: "Account Credits",
  gratuity: "Gratuity",
  other: "Other",
  unmapped: "Unmapped",
};

export function serviceCategoryLabel(category: string) {
  return serviceCategoryLabels[category] ?? category;
}

export const NON_OPERATING_CATEGORIES: Record<string, true> = { gift_card: true, account_credit: true, gratuity: true };
