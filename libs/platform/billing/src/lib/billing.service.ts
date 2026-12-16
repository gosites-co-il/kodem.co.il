import type {
  BillingSnapshot,
  PlanId,
  PublicPricingPlan,
  UpgradeIntentResult,
  WorkspaceId,
} from '@kodem/contracts';
import { publicPricingPlans } from '@kodem/contracts';
import {
  EntitlementsService,
  listPlans,
  SubscriptionService,
  type SubscriptionRepository,
} from '@kodem/platform/subscription';

export interface BillingProvider {
  getSnapshot(workspaceId: WorkspaceId): Promise<BillingSnapshot>;
  /** Plans a workspace can compare and choose from. */
  getPlans(): PublicPricingPlan[];
  upgradeIntent(
    workspaceId: WorkspaceId,
    planId: PlanId,
  ): Promise<UpgradeIntentResult>;
}

export class UnconfiguredBillingProvider implements BillingProvider {
  constructor(
    private readonly subscriptions: SubscriptionService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async getSnapshot(workspaceId: WorkspaceId): Promise<BillingSnapshot> {
    await this.subscriptions.ensureForWorkspace(workspaceId);
    const [subscription, entitlements] = await Promise.all([
      this.subscriptions.getByWorkspace(workspaceId),
      this.entitlements.resolve(workspaceId),
    ]);

    return {
      configured: false,
      subscription: {
        planId: entitlements.planId,
        status: subscription?.status ?? 'active',
      },
      entitlements,
    };
  }

  getPlans(): PublicPricingPlan[] {
    return publicPricingPlans(listPlans());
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

  getPlans(): PublicPricingPlan[] {
    return this.provider.getPlans();
  }

  upgradeIntent(
    workspaceId: WorkspaceId,
    planId: PlanId,
  ): Promise<UpgradeIntentResult> {
    return this.provider.upgradeIntent(workspaceId, planId);
  }
}
