import { getPlan, isAssignablePlanId, listPlans } from './plans';
import { EntitlementsService } from './entitlements.service';
import type { Subscription, WorkspaceId } from '@kodem/contracts';

describe('subscription plans', () => {
  it('defines free plan modules and limits', () => {
    const free = getPlan('free');
    expect(free.modules).toEqual([
      'crm',
      'conversations',
      'knowledge',
      'insights',
      'digital_card',
    ]);
    expect(free.limits).toEqual({
      members: 2,
      events: 500,
      ai_requests: 100,
      workspaces: 1,
    });
  });

  it('gives pro null (unlimited) limits, and reads legacy enterprise as pro', () => {
    expect(getPlan('pro').limits.members).toBeNull();
    expect(getPlan('pro').modules).toContain('external_ai');
    expect(getPlan('enterprise').id).toBe('pro');
  });

  it('falls back to free for unknown or empty plan ids', () => {
    expect(getPlan('no-such-plan').id).toBe('free');
    expect(getPlan(null).id).toBe('free');
  });

  it('lists active plans in order and knows which ids can be assigned', () => {
    expect(listPlans().map((p) => p.id)).toEqual(['free', 'beta', 'starter', 'growth', 'pro']);
    expect(isAssignablePlanId('beta')).toBe(true);
    expect(isAssignablePlanId('enterprise')).toBe(true);
    expect(isAssignablePlanId('no-such-plan')).toBe(false);
    expect(isAssignablePlanId('')).toBe(false);
  });

  it('resolves a legacy enterprise subscription to unlimited pro entitlements', async () => {
    const sub: Subscription = {
      id: 'sub_e',
      workspaceId: 'ws_test' as WorkspaceId,
      planId: 'enterprise',
      status: 'active',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const entitlements = new EntitlementsService({
      findByWorkspaceId: async () => sub,
      create: async () => sub,
      updatePlan: async () => sub,
    });
    const resolved = await entitlements.resolve('ws_test' as WorkspaceId);
    expect(resolved.planId).toBe('pro');
    expect(resolved.limits.ai_requests).toBeNull();
  });

  it('resolves free entitlements modules when no subscription row', async () => {
    const entitlements = new EntitlementsService({
      findByWorkspaceId: async () => null,
      create: async () => {
        throw new Error('should not create');
      },
      updatePlan: async () => {
        throw new Error('should not update');
      },
    });
    const resolved = await entitlements.resolve('ws_test' as WorkspaceId);
    expect(resolved.planId).toBe('free');
    expect(resolved.modules).toEqual(getPlan('free').modules);
    expect(await entitlements.hasModule('ws_test' as WorkspaceId, 'crm')).toBe(
      true,
    );
    expect(
      await entitlements.hasModule('ws_test' as WorkspaceId, 'automation'),
    ).toBe(false);
  });

  it('uses subscription plan when present', async () => {
    const sub: Subscription = {
      id: 'sub_1',
      workspaceId: 'ws_test' as WorkspaceId,
      planId: 'starter',
      status: 'active',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const entitlements = new EntitlementsService({
      findByWorkspaceId: async () => sub,
      create: async () => sub,
      updatePlan: async () => sub,
    });
    expect(
      await entitlements.hasModule('ws_test' as WorkspaceId, 'campaign_manager'),
    ).toBe(true);
  });
});
