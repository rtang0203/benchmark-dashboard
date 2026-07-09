export type Tier = 'freedom' | 'voice' | 'clarity' | 'growth';

export type FeatureKey =
  | 'overview' | 'new_patients' | 'money_finder_teaser'
  | 'pricing_command_center' | 'review_feed'
  | 'ops_stats' | 'provider_scoreboard'
  | 'recommendations' | 'money_finder_full' | 'per_service_profit'
  | 'equipment_pl' | 'staff_comp' | 'percentiles'
  | 'goal_tracker' | 'market_intel_full'
  | 'valuation' | 'diligence_pack' | 'advisor_notes'
  | 'services_tab' | 'data_tab' | 'exit_intent';

export const tierRank: Record<Tier, number> = { freedom: 0, voice: 1, clarity: 2, growth: 3 };

export const featureGate: Record<FeatureKey, Tier> = {
  overview: 'freedom', new_patients: 'freedom', money_finder_teaser: 'freedom',
  pricing_command_center: 'freedom', review_feed: 'freedom',
  ops_stats: 'voice', provider_scoreboard: 'voice',
  recommendations: 'clarity', money_finder_full: 'clarity', per_service_profit: 'clarity',
  equipment_pl: 'clarity', staff_comp: 'clarity', percentiles: 'clarity',
  goal_tracker: 'clarity', market_intel_full: 'clarity',
  valuation: 'growth', diligence_pack: 'growth', advisor_notes: 'growth',
  services_tab: 'freedom', data_tab: 'freedom', exit_intent: 'freedom',
};

export const tierPrices: Record<Tier, string> = {
  freedom: 'Freedom',
  voice: 'Voice',
  clarity: 'Clarity',
  growth: 'Growth',
};

export function canAccessFeature(tier: Tier, feature: FeatureKey) {
  return tierRank[tier] >= tierRank[featureGate[feature]];
}
