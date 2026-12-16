import type {
  ModuleId,
  PlanId,
  ResolvedEntitlements,
  Subscription,
  UsageMetric,
  WorkspaceId,
} from '@kodem/contracts';
import { SubscriptionRepository as DbSubscriptionRepository } from '@kodem/database';
import { defaultPlanCatalog, resolvePlan, type PlanCatalog } from './plan-catalog';

export interface SubscriptionRepository {
  findByWorkspaceId(workspaceId: WorkspaceId): Promise<Subscription | null>;
  create(input: {
    workspaceId: WorkspaceId;
    planId: PlanId;
    status?: Subscription['status'];
    currentPeriodStart?: Date;
    currentPeriodEnd?: Date;
  }): Promise<Subscription>;
  updatePlan(
    workspaceId: WorkspaceId,
    planId: PlanId,
    status?: Subscription['status'],
  ): Promise<Subscription>;
}

/** A workspace used all of a metric its plan allows for this period. */
export class UsageLimitExceededError extends Error {
  constructor(
    readonly metric: UsageMetric,
    readonly limit: number,
    readonly usage: number,
  ) {
    super(`Usage limit exceeded for ${metric}: ${usage}/${limit}`);
    this.name = 'UsageLimitExceededError';
  }
}

export class EntitlementsService {
  private readonly subscriptionRepo: SubscriptionRepository;
  private readonly plans: PlanCatalog;

  constructor(subscriptionRepo?: SubscriptionRepository, plans?: PlanCatalog) {
    this.subscriptionRepo =
      subscriptionRepo ?? new DbSubscriptionRepository();
    this.plans = plans ?? defaultPlanCatalog();
  }

  async resolve(workspaceId: WorkspaceId): Promise<ResolvedEntitlements> {
    const subscription =
      await this.subscriptionRepo.findByWorkspaceId(workspaceId);
    const plan = await resolvePlan(this.plans, subscription?.planId);
    return {
      planId: plan.id,
      modules: [...plan.modules],
      limits: { ...plan.limits },
    };
  }

  async hasModule(
    workspaceId: WorkspaceId,
    moduleId: ModuleId,
  ): Promise<boolean> {
    const entitlements = await this.resolve(workspaceId);
    return entitlements.modules.includes(moduleId);
  }

  async getLimit(
    workspaceId: WorkspaceId,
    metric: UsageMetric,
  ): Promise<number | null> {
    const entitlements = await this.resolve(workspaceId);
    return entitlements.limits[metric];
  }

  async assertLimit(
    workspaceId: WorkspaceId,
    metric: UsageMetric,
    currentUsage: number,
  ): Promise<void> {
    const limit = await this.getLimit(workspaceId, metric);
    if (limit === null) return;
    if (currentUsage >= limit) {
      throw new UsageLimitExceededError(metric, limit, currentUsage);
    }
  }
}
