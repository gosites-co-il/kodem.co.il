import {
  DEFAULT_PRICING_PLANS,
  publicPricingPlans,
  resolvePricingPlan,
  validatePricingPlan,
  type PricingPlan,
} from '@kodem/contracts';

const starter = DEFAULT_PRICING_PLANS.find((p) => p.id === 'starter') as PricingPlan;

describe('price list', () => {
  it('keeps the prices the site shows today, in agorot', () => {
    expect(DEFAULT_PRICING_PLANS.filter((p) => p.public).map((p) => [p.id, p.priceMonthly, p.setupFee])).toEqual([
      ['starter', 39000, 99000],
      ['growth', 79000, 99000],
      ['pro', 149000, 99000],
    ]);
  });

  it('shows visitors only active public plans, without internal fields', () => {
    const plans: PricingPlan[] = [
      ...DEFAULT_PRICING_PLANS,
      { ...starter, id: 'old', public: true, active: false, position: 9 },
      { ...starter, id: 'beta', public: true, position: 10 },
    ];
    const shown = publicPricingPlans(plans);
    expect(shown.map((p) => p.id)).toEqual(['starter', 'growth', 'pro']);
    for (const plan of shown) {
      expect(plan).not.toHaveProperty('paypalPlanId');
      expect(plan).not.toHaveProperty('modules');
      expect(plan).not.toHaveProperty('public');
      expect(plan).not.toHaveProperty('active');
    }
  });

  it('resolves stored ids against a given list, falling back to its free plan', () => {
    const custom = [{ ...starter, id: 'free', name: 'Custom free' }];
    expect(resolvePricingPlan(custom, 'missing').name).toBe('Custom free');
    expect(resolvePricingPlan([], 'missing').id).toBe('free');
    expect(resolvePricingPlan(DEFAULT_PRICING_PLANS, ' enterprise ').id).toBe('pro');
  });
});

describe('validatePricingPlan', () => {
  const base = { ...starter, paypalPlanId: null };

  it('accepts a valid plan and normalizes it', () => {
    const result = validatePricingPlan({ ...base, name: '  Starter  ', features: ['a', '', 'b'], modules: ['crm', 'crm'] });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.plan.name).toBe('Starter');
      expect(result.plan.features).toEqual(['a', 'b']);
      expect(result.plan.modules).toEqual(['crm']);
    }
  });

  it.each([
    ['bad id', { id: 'Starter Plan' }],
    ['legacy id', { id: 'enterprise' }],
    ['missing name', { name: '' }],
    ['negative price', { priceMonthly: -1 }],
    ['fractional price', { priceMonthly: 390.5 }],
    ['other currency', { currency: 'USD' }],
    ['unknown module', { modules: ['crm', 'teleport'] }],
    ['bad limit', { limits: { ...starter.limits, ai_requests: -5 } }],
    ['public beta', { id: 'beta', public: true }],
    ['inactive free', { id: 'free', active: false }],
  ])('refuses %s', (_label, patch) => {
    const result = validatePricingPlan({ ...base, ...patch });
    expect(result.ok).toBe(false);
  });

  it('treats a missing limit as unlimited', () => {
    const result = validatePricingPlan({ ...base, limits: { members: 3 } });
    expect('plan' in result && result.plan.limits).toEqual({ members: 3, events: null, ai_requests: null, workspaces: null, site_pages: null });
  });
});
