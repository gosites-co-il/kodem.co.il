import {
  DEFAULT_PRICING_PLANS,
  type CreateAuditEventInput,
  type PricingPlan,
  type UserId,
} from '@kodem/contracts';
import { StoredPlanCatalog } from './plan-catalog';
import {
  InvalidPricingPlanError,
  PricingPlanExistsError,
  PricingPlanNotFoundError,
  PricingService,
} from './pricing.service';

const clone = (): PricingPlan[] => DEFAULT_PRICING_PLANS.map((p) => ({ ...p, paypalPlanId: null }));
const admin = 'usr_admin' as UserId;

describe('StoredPlanCatalog', () => {
  it('caches stored plans for a minute', async () => {
    let reads = 0;
    let now = 0;
    const catalog = new StoredPlanCatalog({ list: async () => (reads++, clone()) }, () => now);
    await catalog.list();
    now = 59_000;
    await catalog.list();
    expect(reads).toBe(1);
    now = 61_000;
    await catalog.list();
    expect(reads).toBe(2);
    catalog.invalidate();
    await catalog.list();
    expect(reads).toBe(3);
  });

  it('falls back to the built-in plans when the table is empty or the database fails', async () => {
    const empty = new StoredPlanCatalog({ list: async () => [] });
    expect((await empty.list()).map((p) => p.id)).toEqual(DEFAULT_PRICING_PLANS.map((p) => p.id));

    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = new StoredPlanCatalog({ list: async () => Promise.reject(new Error('db down')) });
    expect((await broken.list()).find((p) => p.id === 'free')?.limits.ai_requests).toBe(100);
    error.mockRestore();
  });

  it('keeps serving the last good list when the database fails later', async () => {
    let now = 0;
    let fail = false;
    const edited = clone().map((p) => (p.id === 'starter' ? { ...p, priceMonthly: 12300 } : p));
    const catalog = new StoredPlanCatalog(
      { list: async () => (fail ? Promise.reject(new Error('db down')) : edited) },
      () => now,
    );
    await catalog.list();
    fail = true;
    now = 120_000;
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await catalog.list()).find((p) => p.id === 'starter')?.priceMonthly).toBe(12300);
    error.mockRestore();
  });
});

describe('PricingService', () => {
  function setup(counts: Record<string, number> = {}) {
    let plans = clone();
    const audits: CreateAuditEventInput[] = [];
    let invalidated = 0;
    const service = new PricingService({
      repo: {
        list: async () => plans,
        findById: async (id) => plans.find((p) => p.id === id) ?? null,
        create: async (plan) => {
          plans = [...plans, plan];
          return plan;
        },
        update: async (plan) => {
          plans = plans.map((p) => (p.id === plan.id ? plan : p));
          return plan;
        },
        subscriberCounts: async () => counts,
      },
      audit: {
        record: async (input) => {
          audits.push(input);
          return { id: 'a', createdAt: new Date(), ...input };
        },
      },
      catalog: { list: async () => plans, invalidate: () => void invalidated++ },
    });
    return { service, audits, plans: () => plans, invalidated: () => invalidated };
  }

  it('updates a price, audits only what changed, and refreshes the cache', async () => {
    const t = setup();
    const updated = await t.service.update('starter', { priceMonthly: 42000, name: 'Starter' }, admin);
    expect(updated.priceMonthly).toBe(42000);
    expect(t.audits).toEqual([
      {
        actorId: admin,
        targetId: 'starter',
        action: 'pricing.plan_updated',
        metadata: { changes: { priceMonthly: { from: 39000, to: 42000 } } },
      },
    ]);
    expect(t.invalidated()).toBe(1);
  });

  it('does nothing when nothing changed', async () => {
    const t = setup();
    await t.service.update('starter', { name: 'Starter' }, admin);
    expect(t.audits).toEqual([]);
    expect(t.invalidated()).toBe(0);
  });

  it('never changes a plan id and refuses invalid edits', async () => {
    const t = setup();
    const updated = await t.service.update('growth', { id: 'hacked' }, admin);
    expect(updated.id).toBe('growth');
    await expect(t.service.update('beta', { public: true }, admin)).rejects.toBeInstanceOf(InvalidPricingPlanError);
    await expect(t.service.update('free', { active: false }, admin)).rejects.toBeInstanceOf(InvalidPricingPlanError);
    await expect(t.service.update('starter', { priceMonthly: -1 }, admin)).rejects.toThrow('מחיר חודשי לא תקין');
    await expect(t.service.update('missing', {}, admin)).rejects.toBeInstanceOf(PricingPlanNotFoundError);
  });

  it('creates a new plan once', async () => {
    const t = setup();
    const input = { ...clone()[2], id: 'agency', name: 'Agency', position: 5 };
    await t.service.create(input, admin);
    expect(t.plans().map((p) => p.id)).toContain('agency');
    expect(t.audits[0]).toMatchObject({ action: 'pricing.plan_created', targetId: 'agency' });
    await expect(t.service.create(input, admin)).rejects.toBeInstanceOf(PricingPlanExistsError);
  });

  it('lists plans for admins with subscribers, counting legacy enterprise as pro', async () => {
    const t = setup({ free: 7, enterprise: 2, pro: 1 });
    const list = await t.service.adminList();
    const by = Object.fromEntries(list.map((p) => [p.id, p]));
    expect(by['free']).toMatchObject({ subscribers: 7, system: true });
    expect(by['pro']).toMatchObject({ subscribers: 3, system: false });
    expect(by['beta']).toMatchObject({ subscribers: 0, system: true });
  });

  it('shows visitors only active public plans', async () => {
    const t = setup();
    await t.service.update('growth', { active: false }, admin);
    expect((await t.service.publicPlans()).map((p) => p.id)).toEqual(['starter', 'pro']);
  });
});
