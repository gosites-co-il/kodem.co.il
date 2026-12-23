import {
  emptyBusinessKnowledge,
  type BusinessProfile,
  type KnowledgeValue,
  type ProfileProvenanceField,
  type WorkspaceId,
} from '@kodem/contracts';
import { agentKnowledge, approveFacts, pendingFacts, withSuggestedInstructions } from './agent-knowledge';
import { BusinessProfileChangedError } from './business-details';

const kv = <T>(value: T, verified = false): KnowledgeValue<T> => ({ value, source: 'website', confidence: 0.7, verified });

function profile(approved: ProfileProvenanceField[] = [], partial: Partial<BusinessProfile> = {}): BusinessProfile {
  return {
    workspaceId: 'ws_1' as WorkspaceId,
    name: 'מספרת דנה',
    industry: 'יופי',
    emails: [],
    phones: ['03-5555555'],
    addresses: ['הרצל 1'],
    socialProfiles: [],
    services: ['תספורת'],
    products: ['שמפו'],
    communicationChannels: [],
    hypotheses: [],
    // The website scan writes here too, so it does not count as approval.
    verifiedFields: ['phones', 'services'],
    sourceData: {
      fieldProvenance: { fields: Object.fromEntries(approved.map((f) => [f, { source: 'USER', verified: true }])) },
    },
    knowledge: { ...emptyBusinessKnowledge(), openingHours: kv({ text: '9–18' }), paymentMethods: [kv('ביט', true)], instructions: kv('דבר בקצרה') },
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...partial,
  };
}

describe('agentKnowledge', () => {
  it('gives the agent the name and only approved facts', () => {
    const { business, knowledge } = agentKnowledge(profile(['phone']));
    expect(business).toEqual({ name: 'מספרת דנה', services: [], phones: ['03-5555555'], emails: [], addresses: [] });
    expect(knowledge.openingHours).toBeUndefined();
    expect(knowledge.paymentMethods).toHaveLength(1);
  });

  it('gives services and products once each is approved, never the placeholder', () => {
    expect(agentKnowledge(profile(['services'])).business.services).toEqual(['תספורת']);
    expect(agentKnowledge(profile(['services', 'products'])).business.services).toEqual(['תספורת', 'שמפו']);
    expect(agentKnowledge(profile(['services'], { services: ['שירות ליבה'] })).business.services).toEqual([]);
  });

  it('can include unapproved facts, but never unapproved instructions', () => {
    const { business, knowledge } = agentKnowledge(profile(), { approvedOnly: false });
    expect(business.addresses).toEqual(['הרצל 1']);
    expect(knowledge.openingHours?.value.text).toBe('9–18');
    expect(business.instructions).toBeUndefined();
  });

  it('passes approved instructions', () => {
    const p = profile([], { knowledge: { ...emptyBusinessKnowledge(), instructions: kv('דבר בקצרה', true) } });
    expect(agentKnowledge(p).business.instructions).toBe('דבר בקצרה');
  });
});

describe('approving facts', () => {
  it('approves exactly the facts the owner saw', () => {
    const p = profile();
    const items = pendingFacts(p);
    expect(items.map((i) => i.id)).toEqual([
      'details:industry', 'details:phones', 'details:addresses', 'details:services', 'details:products', 'openingHours',
    ]);
    const next = approveFacts(p, [{ id: 'details:phones', text: '03-5555555' }, { id: 'openingHours', text: '9–18' }]);
    expect(pendingFacts(next).map((i) => i.id)).toEqual(['details:industry', 'details:addresses', 'details:services', 'details:products']);
    expect(pendingFacts(approveFacts(p, items))).toEqual([]);
  });

  it('refuses a fact that changed since the owner saw it', () => {
    expect(() => approveFacts(profile(), [{ id: 'details:phones', text: '03-1111111' }])).toThrow(BusinessProfileChangedError);
    expect(() => approveFacts(profile(), [{ id: 'gone', text: 'x' }])).toThrow(BusinessProfileChangedError);
  });
});

describe('withSuggestedInstructions', () => {
  const report = { understanding: { agentPlan: { systemPrompt: 'אתה הנציג', overview: '', workflow: '', tools: [] } } } as never;

  it('offers the written instructions for approval until the owner decides', () => {
    expect(withSuggestedInstructions(emptyBusinessKnowledge(), report).instructions).toMatchObject({ value: 'אתה הנציג', verified: false, source: 'ai' });
    const own = { ...emptyBusinessKnowledge(), instructions: kv('שלי', true) };
    expect(withSuggestedInstructions(own, report)).toBe(own);
    const removed = { ...emptyBusinessKnowledge(), removed: ['instructions'] };
    expect(withSuggestedInstructions(removed, report)).toBe(removed);
  });
});
