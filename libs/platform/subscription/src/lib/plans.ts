import {
  DEFAULT_PRICING_PLANS,
  resolvePricingPlan,
  type PlanId,
  type PricingPlan,
  type UsageMetric,
} from '@kodem/contracts';

export type { PlanId, PricingPlan, UsageMetric };

/**
 * The built-in price list (the fallback when stored plans are unavailable).
 * Runtime code should ask a PlanCatalog instead.
 */
export function getPlan(planId: PlanId | null | undefined): PricingPlan {
  return resolvePricingPlan(DEFAULT_PRICING_PLANS, planId);
}

/** Active built-in plans in display order. */
export function listPlans(): PricingPlan[] {
  return DEFAULT_PRICING_PLANS.filter((p) => p.active).sort((a, b) => a.position - b.position);
}
