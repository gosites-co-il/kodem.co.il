import {
  normalizePlanId,
  publicPricingPlans,
  SYSTEM_PLAN_IDS,
  validatePricingPlan,
  type AdminPricingPlan,
  type PricingPlan,
  type PublicPricingPlan,
  type UserId,
} from '@kodem/contracts';
import { PricingPlanRepository } from '@kodem/database';
import { AuditService } from '@kodem/platform/audit';
import { defaultPlanCatalog, type PlanCatalog } from './plan-catalog';

export class PricingPlanNotFoundError extends Error {
  constructor(readonly planId: string) {
    super('התוכנית לא נמצאה');
    this.name = 'PricingPlanNotFoundError';
  }
}

export class PricingPlanExistsError extends Error {
  constructor(readonly planId: string) {
    super(`כבר קיימת תוכנית עם המזהה ${planId}`);
    this.name = 'PricingPlanExistsError';
  }
}

export class InvalidPricingPlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidPricingPlanError';
  }
}

export interface PricingServiceDeps {
  repo: Pick<PricingPlanRepository, 'list' | 'findById' | 'create' | 'update' | 'subscriberCounts'>;
  audit: Pick<AuditService, 'record'>;
  catalog: PlanCatalog & { invalidate?(): void };
}

const TRACKED_FIELDS: (keyof PricingPlan)[] = [
  'name',
  'tagline',
  'badge',
  'ctaLabel',
  'priceMonthly',
  'setupFee',
  'vatIncluded',
  'features',
  'modules',
  'limits',
  'public',
  'selfServe',
  'active',
  'position',
  'paypalPlanId',
];

/** Fields whose value changed, as { field: { from, to } } for the audit log. */
function changes(before: PricingPlan, after: PricingPlan): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const field of TRACKED_FIELDS) {
    const from = before[field] ?? null;
    const to = after[field] ?? null;
    if (JSON.stringify(from) !== JSON.stringify(to)) out[field] = { from, to };
  }
  return out;
}

/**
 * The price list: what visitors see, what admins edit. Plans are never
 * deleted; a plan with subscribers is hidden or deactivated instead.
 */
export class PricingService {
  private readonly deps: PricingServiceDeps;

  constructor(deps?: Partial<PricingServiceDeps>) {
    this.deps = {
      repo: deps?.repo ?? new PricingPlanRepository(),
      audit: deps?.audit ?? new AuditService(),
      catalog: deps?.catalog ?? defaultPlanCatalog(),
    };
  }

  /** Active public plans for the site and the in-app comparison. */
  async publicPlans(): Promise<PublicPricingPlan[]> {
    return publicPricingPlans(await this.deps.catalog.list());
  }

  async adminList(): Promise<AdminPricingPlan[]> {
    const [plans, counts] = await Promise.all([this.deps.repo.list(), this.deps.repo.subscriberCounts()]);
    const subscribers: Record<string, number> = {};
    for (const [storedId, count] of Object.entries(counts)) {
      const id = normalizePlanId(storedId);
      subscribers[id] = (subscribers[id] ?? 0) + count;
    }
    return plans.map((plan) => ({
      ...plan,
      subscribers: subscribers[plan.id] ?? 0,
      system: SYSTEM_PLAN_IDS.includes(plan.id),
    }));
  }

  async create(input: unknown, actorId: UserId | null): Promise<PricingPlan> {
    const checked = validatePricingPlan(input);
    if ('message' in checked) throw new InvalidPricingPlanError(checked.message);
    if (await this.deps.repo.findById(checked.plan.id)) throw new PricingPlanExistsError(checked.plan.id);
    const created = await this.deps.repo.create(checked.plan);
    await this.deps.audit.record({
      actorId,
      targetId: created.id,
      action: 'pricing.plan_created',
      metadata: { plan: created },
    });
    this.deps.catalog.invalidate?.();
    return created;
  }

  /** Replace a plan's editable fields. The id cannot change. */
  async update(planId: string, input: unknown, actorId: UserId | null): Promise<PricingPlan> {
    const before = await this.deps.repo.findById(planId);
    if (!before) throw new PricingPlanNotFoundError(planId);
    const raw = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
    const checked = validatePricingPlan({ ...before, ...raw, id: before.id });
    if ('message' in checked) throw new InvalidPricingPlanError(checked.message);
    const diff = changes(before, checked.plan);
    if (!Object.keys(diff).length) return before;
    const updated = await this.deps.repo.update(checked.plan);
    await this.deps.audit.record({
      actorId,
      targetId: updated.id,
      action: 'pricing.plan_updated',
      metadata: { changes: diff },
    });
    this.deps.catalog.invalidate?.();
    return updated;
  }
}
