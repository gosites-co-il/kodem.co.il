import {
  DEFAULT_PRICING_PLANS,
  normalizePlanId,
  resolvePricingPlan,
  type PricingPlan,
} from '@kodem/contracts';
import { PricingPlanRepository } from '@kodem/database';

/** Where plans come from. Entitlements, billing and admin all ask this. */
export interface PlanCatalog {
  /** Every stored plan, active or not, in display order. */
  list(): Promise<PricingPlan[]>;
}

/** The plans in code. Used in tests and as the fallback. */
export const builtInPlanCatalog: PlanCatalog = {
  list: async () => DEFAULT_PRICING_PLANS.map((p) => ({ ...p })),
};

const CACHE_MS = 60_000;

/**
 * Plans from the PricingPlan table, cached for a minute per process. When the
 * table is empty or the database fails, the last good list (or the built-in
 * one) is used, so limits are never missing.
 */
export class StoredPlanCatalog implements PlanCatalog {
  private cache: { at: number; plans: PricingPlan[] } | null = null;

  constructor(
    private readonly repo: Pick<PricingPlanRepository, 'list'> = new PricingPlanRepository(),
    private readonly now: () => number = Date.now,
  ) {}

  async list(): Promise<PricingPlan[]> {
    if (this.cache && this.now() - this.cache.at < CACHE_MS) return this.cache.plans;
    try {
      const stored = await this.repo.list();
      const plans = stored.length ? stored : await builtInPlanCatalog.list();
      this.cache = { at: this.now(), plans };
      return plans;
    } catch (err) {
      console.error('[pricing] stored plans unavailable, using fallback', err);
      return this.cache?.plans ?? builtInPlanCatalog.list();
    }
  }

  /** Drop the cache so the next read sees an edit made in this process. */
  invalidate(): void {
    this.cache = null;
  }
}

let shared: StoredPlanCatalog | null = null;

/** The process-wide stored catalog (created on first use). */
export function defaultPlanCatalog(): StoredPlanCatalog {
  shared ??= new StoredPlanCatalog();
  return shared;
}

export async function resolvePlan(catalog: PlanCatalog, planId: string | null | undefined): Promise<PricingPlan> {
  return resolvePricingPlan(await catalog.list(), planId);
}

/** Active plans in display order. */
export async function activePlans(catalog: PlanCatalog): Promise<PricingPlan[]> {
  return (await catalog.list()).filter((p) => p.active).sort((a, b) => a.position - b.position);
}

/** Whether a plan id names an active plan (legacy aliases allowed). */
export async function isAssignablePlan(catalog: PlanCatalog, planId: string | null | undefined): Promise<boolean> {
  if (!planId?.trim()) return false;
  const id = normalizePlanId(planId);
  return (await activePlans(catalog)).some((p) => p.id === id);
}
