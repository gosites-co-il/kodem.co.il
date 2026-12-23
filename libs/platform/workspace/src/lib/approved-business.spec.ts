import {
  emptyBusinessKnowledge,
  type BusinessProfile,
  type KnowledgeSource,
  type KnowledgeValue,
  type WorkspaceId,
  type WorkspaceSetupData,
} from '@kodem/contracts';
import { carryApproved, isSameBusiness } from './approved-business';
import { emptyReportDraft } from './report-draft.builder';

const ws = 'ws_1' as WorkspaceId;

function kv<T>(value: T, source: KnowledgeSource, verified = false): KnowledgeValue<T> {
  return { value, source, confidence: 0.8, verified };
}

const cut = (priceFrom: number) => ({ item: 'תספורת', priceFrom, currency: 'ILS' });

function profile(partial: Partial<BusinessProfile> = {}): BusinessProfile {
  return {
    workspaceId: ws,
    name: 'מספרת דנה',
    website: 'https://dana.co.il',
    emails: [],
    phones: ['03-5555555'],
    addresses: [],
    socialProfiles: [],
    services: ['תספורת'],
    products: [],
    communicationChannels: [],
    hypotheses: [],
    verifiedFields: ['phone'],
    sourceData: { fieldProvenance: { fields: { phone: { source: 'USER', verified: true } } } },
    knowledge: { ...emptyBusinessKnowledge(), pricing: [kv(cut(120), 'user', true)], removed: ['tone'] },
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...partial,
  };
}

function setup(business: WorkspaceSetupData['business'], partial: Partial<WorkspaceSetupData> = {}): WorkspaceSetupData {
  return { business, ...partial };
}

describe('isSameBusiness', () => {
  it('follows the website when both are known', () => {
    expect(isSameBusiness(setup({ name: 'שם אחר', websiteUrl: 'http://www.dana.co.il/about' }), profile())).toBe(true);
    expect(isSameBusiness(setup({ name: 'מספרת דנה', websiteUrl: 'https://other.co.il' }), profile())).toBe(false);
  });

  it('treats a corrected name or an added website as the same business', () => {
    expect(isSameBusiness(setup({ name: 'מספרת דנה והבנות' }), profile({ website: undefined }))).toBe(true);
    expect(isSameBusiness(setup({ name: 'מספרת דנה', websiteUrl: 'https://dana.co.il' }), profile({ website: undefined }))).toBe(true);
  });

  it('does not confuse two pages on the same social network', () => {
    const page = profile({ website: 'https://facebook.com/dana' });
    expect(isSameBusiness(setup({ name: 'פיצה', websiteUrl: 'https://facebook.com/pizza' }), page)).toBe(false);
    expect(isSameBusiness(setup({ name: 'אחר', websiteUrl: 'https://www.facebook.com/dana/' }), page)).toBe(true);
    expect(isSameBusiness(setup({ name: 'מספרת דנה', websiteUrl: 'https://dana.co.il' }), page)).toBe(true);
  });
});

describe('carryApproved', () => {
  const business = { name: 'מספרת דנה', websiteUrl: 'https://dana.co.il' };

  it('puts what was approved back on the approval screen, next to new findings', () => {
    const found = {
      ...emptyBusinessKnowledge(),
      pricing: [kv(cut(100), 'website')],
      paymentMethods: [kv('ביט', 'website')],
      tone: kv('רשמי', 'ai'),
    };
    const next = carryApproved(
      setup(business, { businessReport: { ...emptyReportDraft(ws, 'completed'), knowledge: found } }),
      profile(),
    );
    expect(next.businessReport?.knowledge?.pricing.map((p) => p.value.priceFrom)).toEqual([120]);
    expect(next.businessReport?.knowledge?.paymentMethods).toHaveLength(1);
    expect(next.businessReport?.knowledge?.tone).toBeUndefined();
  });

  it('keeps the approved details, fills empty ones, and takes the name just typed', () => {
    const next = carryApproved(
      setup(
        { ...business, name: 'דנה עיצוב שיער' },
        {
          businessReport: emptyReportDraft(ws, 'completed'),
          confirmedProfile: {
            businessName: 'Dana',
            emails: ['a@dana.co.il'],
            phones: ['09-9999999'],
            addresses: [],
            socialProfiles: ['https://instagram.com/dana'],
            services: [],
            products: [],
            fieldStatus: {},
          },
        },
      ),
      profile(),
    );
    expect(next.confirmedProfile).toMatchObject({
      businessName: 'דנה עיצוב שיער',
      phones: ['03-5555555'],
      emails: ['a@dana.co.il'],
      socialProfiles: ['https://instagram.com/dana'],
      services: ['תספורת'],
    });
    expect(next.confirmedProfile?.fieldStatus['phones']).toBe('verified');
    expect(next.confirmedProfile?.fieldStatus['services']).toBe('detected');
  });

  it('brings nothing over when the owner switched to another business', () => {
    const other = setup(
      { name: 'פיצה', websiteUrl: 'https://pizza.co.il' },
      { businessReport: emptyReportDraft(ws, 'completed') },
    );
    expect(carryApproved(other, profile())).toBe(other);
    expect(carryApproved(other, null)).toBe(other);
  });
});
