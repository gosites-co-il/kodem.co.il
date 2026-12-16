import {
  DEFAULT_PRICING_PLANS,
  normalizePlanId,
  resolvePricingPlan,
  type PlanId,
  type PricingPlan,
  type UsageMetric,
} from '@kodem/contracts';

export type { PlanId, PricingPlan, UsageMetric };

/**
 * The built-in price list. Stored plans replace it once the pricing table
 * exists; until then (and as the fallback) these are the plans.
 */
export function getPlan(planId: PlanId | null | undefined): PricingPlan {
  return resolvePricingPlan(DEFAULT_PRICING_PLANS, planId);
}

/** Active plans in display order. */
export function listPlans(): PricingPlan[] {
  return DEFAULT_PRICING_PLANS.filter((p) => p.active).sort((a, b) => a.position - b.position);
}

/** Whether a plan id names an active plan (legacy aliases allowed). */
export function isAssignablePlanId(planId: string | null | undefined): boolean {
  if (!planId?.trim()) return false;
  const id = normalizePlanId(planId);
  return listPlans().some((p) => p.id === id);
}
