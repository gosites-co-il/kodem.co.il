import type {
  BillingSnapshot,
  PlanId,
  PublicPricingPlan,
  UpgradeIntentResult,
  WorkspaceId,
} from '@kodem/contracts';
import { publicPricingPlans } from '@kodem/contracts';
import {
  defaultPlanCatalog,
  EntitlementsService,
  resolvePlan,
  SubscriptionService,
  type PlanCatalog,
  type SubscriptionRepository,
} from '@kodem/platform/subscription';

export interface BillingProvider {
  getSnapshot(workspaceId: WorkspaceId): Promise<BillingSnapshot>;
  /** Plans a workspace can compare and choose from. */
  getPlans(): Promise<PublicPricingPlan[]>;
  upgradeIntent(
    workspaceId: WorkspaceId,
    planId: PlanId,
  ): Promise<UpgradeIntentResult>;
}

export class UnconfiguredBillingProvider implements BillingProvider {
  constructor(
    private readonly subscriptions: SubscriptionService,
    private readonly entitlements: EntitlementsService,
    private readonly plans: PlanCatalog = defaultPlanCatalog(),
  ) {}

  async getSnapshot(workspaceId: WorkspaceId): Promise<BillingSnapshot> {
    await this.subscriptions.ensureForWorkspace(workspaceId);
    const [subscription, entitlements] = await Promise.all([
      this.subscriptions.getByWorkspace(workspaceId),
      this.entitlements.resolve(workspaceId),
    ]);

    const plan = await resolvePlan(this.plans, entitlements.planId);

    return {
      configured: false,
      subscription: {
        planId: entitlements.planId,
        planName: plan.name,
        status: subscription?.status ?? 'active',
      },
      entitlements,
    };
  }

  async getPlans(): Promise<PublicPricingPlan[]> {
    return publicPricingPlans(await this.plans.list());
  }

  async upgradeIntent(
    _workspaceId: WorkspaceId,
    planId: PlanId,
  ): Promise<UpgradeIntentResult> {
    return {
      configured: false,
      message: 'Billing is not configured',
      planId,
    };
  }
}

export class BillingService {
  private readonly provider: BillingProvider;

  constructor(
    subscriptionRepo?: SubscriptionRepository,
    provider?: BillingProvider,
  ) {
    const subscriptions = new SubscriptionService(subscriptionRepo);
    const entitlements = new EntitlementsService(subscriptionRepo);
    this.provider =
      provider ??
      new UnconfiguredBillingProvider(subscriptions, entitlements);
  }

  getSnapshot(workspaceId: WorkspaceId): Promise<BillingSnapshot> {
    return this.provider.getSnapshot(workspaceId);
  }

  getPlans(): Promise<PublicPricingPlan[]> {
    return this.provider.getPlans();
  }

  upgradeIntent(
    workspaceId: WorkspaceId,
    planId: PlanId,
  ): Promise<UpgradeIntentResult> {
    return this.provider.upgradeIntent(workspaceId, planId);
  }
}
