export const serviceCategoryLabels: Record<string, string> = {
  tox: "Neuromodulators",
  filler: "Fillers",
  biostimulator: "Biostimulators",
  laser: "Laser & Energy",
  skin: "Skin & Facial",
  wellness: "Wellness & Weight Management",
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
