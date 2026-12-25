import { useEffect, useState } from 'react';
import {
  agorotToIls,
  DEFAULT_PRICING_PLANS,
  publicPricingPlans,
  type PublicPricingPlan,
} from '@kodem/contracts';
import { SITE_CONFIG } from './site-config';

const TIMEOUT_MS = 5000;

/** The live price list, or null when the API is unreachable or answers oddly. */
async function fetchPlans(): Promise<PublicPricingPlan[] | null> {
  try {
    const response = await fetch(`${SITE_CONFIG.apiUrl}/public/pricing`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { plans?: unknown };
    return Array.isArray(body.plans) && body.plans.every(isPlan) ? body.plans : null;
  } catch {
    return null;
  }
}

function isPlan(value: unknown): value is PublicPricingPlan {
  const plan = value as Partial<PublicPricingPlan> | null;
  return (
    typeof plan?.id === 'string' &&
    typeof plan.name === 'string' &&
    typeof plan.priceMonthly === 'number' &&
    typeof plan.setupFee === 'number' &&
    Array.isArray(plan.features)
  );
}

let built: Promise<PublicPricingPlan[]> | null = null;

/**
 * Plans for the static HTML, read once per build. The built-in list is used
 * when the API is down, so a build never fails on it.
 */
export function plansForBuild(): Promise<PublicPricingPlan[]> {
  built ??= fetchPlans().then((plans) => {
    if (plans) return plans;
    console.warn('[pricing] API unavailable at build time, using the built-in plans');
    return publicPricingPlans(DEFAULT_PRICING_PLANS);
  });
  return built;
}

/** Starts from the plans in the static HTML and replaces them with the live ones. */
export function useLivePlans(initial: PublicPricingPlan[]): PublicPricingPlan[] {
  const [plans, setPlans] = useState(initial);
  useEffect(() => {
    let mounted = true;
    void fetchPlans().then((live) => {
      if (mounted && live) setPlans(live);
    });
    return () => {
      mounted = false;
    };
  }, []);
  return plans;
}

/** Whole shekels without decimals, anything else with agorot (99.90, not 100). */
export function formatPrice(agorot: number): string {
  return new Intl.NumberFormat('he-IL', {
    style: 'currency',
    currency: 'ILS',
    minimumFractionDigits: agorot % 100 === 0 ? 0 : 2,
  }).format(agorotToIls(agorot));
}

export const vatNote = (plan: PublicPricingPlan) => (plan.vatIncluded ? 'כולל מע״מ' : 'לפני מע״מ');

export const planCta = (plan: PublicPricingPlan) =>
  plan.ctaLabel ?? (plan.selfServe ? `מתחילים עם ${plan.name}` : 'דברו איתנו');
