import { mapPricingPlanRow } from './pricing-repository';

const row = {
  id: 'free',
  name: 'Free',
  tagline: '',
  badge: null,
  ctaLabel: null,
  priceMonthly: 0,
  setupFee: 0,
  currency: 'ILS',
  vatIncluded: false,
  features: [],
  modules: [],
  limits: { members: 2, events: 500, ai_requests: 100, workspaces: 1 } as unknown,
  public: false,
  selfServe: true,
  active: true,
  position: 0,
  paypalPlanId: null,
};

describe('mapPricingPlanRow limits', () => {
  it('gives a plan stored before a metric existed its built-in limit, not unlimited', () => {
    expect(mapPricingPlanRow(row).limits).toEqual({
      members: 2,
      events: 500,
      ai_requests: 100,
      workspaces: 1,
      site_pages: 30,
    });
    expect(mapPricingPlanRow({ ...row, id: 'growth' }).limits.site_pages).toBe(1000);
  });

  it('keeps an explicit null as unlimited', () => {
    expect(mapPricingPlanRow({ ...row, limits: { site_pages: null } }).limits.site_pages).toBeNull();
  });

  it("gives an unknown plan Free's limit when it has none stored", () => {
    expect(mapPricingPlanRow({ ...row, id: 'custom' }).limits.site_pages).toBe(30);
  });
});
