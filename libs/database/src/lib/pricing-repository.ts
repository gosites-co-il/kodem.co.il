import {
  ALL_MODULE_IDS,
  DEFAULT_PRICING_PLANS,
  USAGE_METRICS,
  resolvePricingPlan,
  type ModuleId,
  type PricingPlan,
  type UsageMetric,
} from '@kodem/contracts';
import { getPrismaClient } from './client';

type PricingPlanRow = {
  id: string;
  name: string;
  tagline: string;
  badge: string | null;
  ctaLabel: string | null;
  priceMonthly: number;
  setupFee: number;
  currency: string;
  vatIncluded: boolean;
  features: unknown;
  modules: string[];
  limits: unknown;
  public: boolean;
  selfServe: boolean;
  active: boolean;
  position: number;
  paypalPlanId: string | null;
};

/** Rows are trusted only as far as their shape: unknown modules and bad limits are dropped. */
export function mapPricingPlanRow(row: PricingPlanRow): PricingPlan {
  const rawLimits = row.limits && typeof row.limits === 'object' ? (row.limits as Record<string, unknown>) : {};
  // A row saved before a metric existed has no key for it. That is not "unlimited" (an explicit null).
  const builtIn = resolvePricingPlan(DEFAULT_PRICING_PLANS, row.id).limits;
  const limits = {} as Record<UsageMetric, number | null>;
  for (const metric of USAGE_METRICS) {
    const value = metric in rawLimits ? rawLimits[metric] : builtIn[metric];
    limits[metric] = typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  }
  return {
    id: row.id,
    name: row.name,
    tagline: row.tagline,
    badge: row.badge,
    ctaLabel: row.ctaLabel,
    priceMonthly: row.priceMonthly,
    setupFee: row.setupFee,
    currency: 'ILS',
    vatIncluded: row.vatIncluded,
    features: Array.isArray(row.features) ? row.features.filter((f): f is string => typeof f === 'string') : [],
    modules: row.modules.filter((m): m is ModuleId => ALL_MODULE_IDS.includes(m as ModuleId)),
    limits,
    public: row.public,
    selfServe: row.selfServe,
    active: row.active,
    position: row.position,
    paypalPlanId: row.paypalPlanId,
  };
}

function toData(plan: PricingPlan) {
  return {
    name: plan.name,
    tagline: plan.tagline,
    badge: plan.badge,
    ctaLabel: plan.ctaLabel,
    priceMonthly: plan.priceMonthly,
    setupFee: plan.setupFee,
    currency: plan.currency,
    vatIncluded: plan.vatIncluded,
    features: plan.features,
    modules: plan.modules,
    limits: plan.limits,
    public: plan.public,
    selfServe: plan.selfServe,
    active: plan.active,
    position: plan.position,
    paypalPlanId: plan.paypalPlanId ?? null,
  };
}

/** The price list. Global: plans belong to no workspace. Never deletes. */
export class PricingPlanRepository {
  private readonly db = getPrismaClient();

  async list(): Promise<PricingPlan[]> {
    const rows = await this.db.pricingPlan.findMany({ orderBy: [{ position: 'asc' }, { id: 'asc' }] });
    return rows.map(mapPricingPlanRow);
  }

  async findById(id: string): Promise<PricingPlan | null> {
    const row = await this.db.pricingPlan.findUnique({ where: { id } });
    return row ? mapPricingPlanRow(row) : null;
  }

  async create(plan: PricingPlan): Promise<PricingPlan> {
    const row = await this.db.pricingPlan.create({ data: { id: plan.id, ...toData(plan) } });
    return mapPricingPlanRow(row);
  }

  async update(plan: PricingPlan): Promise<PricingPlan> {
    const row = await this.db.pricingPlan.update({ where: { id: plan.id }, data: toData(plan) });
    return mapPricingPlanRow(row);
  }

  /** Subscriptions per stored plan id (legacy ids as stored). */
  async subscriberCounts(): Promise<Record<string, number>> {
    const groups = await this.db.subscription.groupBy({ by: ['planId'], _count: { _all: true } });
    return Object.fromEntries(groups.map((g) => [g.planId, g._count._all]));
  }
}
