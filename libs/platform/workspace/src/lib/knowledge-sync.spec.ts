import {
  emptyBusinessKnowledge,
  type BusinessKnowledge,
  type BusinessProfile,
  type WorkspaceId,
} from '@kodem/contracts';
import { applyKnowledgeDraft, knowledgeFromOfficialFacts } from './knowledge-sync';
import { recordFromProfile, recordFromSetup } from './profile-record';

const ownerHours: BusinessKnowledge = {
  ...emptyBusinessKnowledge(),
  openingHours: {
    value: { text: 'א׳–ה׳ 08:00–16:00' },
    source: 'user',
    confidence: 1,
    verified: true,
  },
};

describe('applyKnowledgeDraft', () => {
  it('adds draft knowledge but never overwrites what the owner confirmed', () => {
    const merged = applyKnowledgeDraft(ownerHours, {
      openingHours: { value: { text: 'א׳–ה׳ 09:00–18:00' }, source: 'schema_org', confidence: 0.8 },
      faqs: [{ value: { question: 'יש חניה?', answer: 'כן' }, source: 'website', confidence: 0.7 }],
    });
    expect(merged.openingHours?.value.text).toBe('א׳–ה׳ 08:00–16:00');
    expect(merged.faqs).toHaveLength(1);
  });

  it('treats a tampered or missing draft as empty', () => {
    expect(applyKnowledgeDraft(undefined, 'junk')).toEqual(emptyBusinessKnowledge());
    expect(
      applyKnowledgeDraft(undefined, { faqs: [{ value: { question: 'q' }, source: 'hacker' }] }).faqs,
    ).toEqual([]);
  });
});

describe('knowledgeFromOfficialFacts', () => {
  it('maps synced opening hours with the connection as source', () => {
    const k = knowledgeFromOfficialFacts([
      { field: 'phone', value: '03-1', source: 'GOOGLE_BUSINESS' },
      { field: 'openingHours', value: 'Sun-Thu 9-18', source: 'GOOGLE_BUSINESS' },
    ]);
    expect(k.openingHours).toMatchObject({ value: { text: 'Sun-Thu 9-18' }, source: 'google_business' });
  });
});

describe('record view knowledge', () => {
  const profile = {
    workspaceId: 'ws-1' as WorkspaceId,
    name: 'מספרת דנה',
    emails: [],
    phones: [],
    addresses: [],
    socialProfiles: [],
    services: [],
    products: [],
    communicationChannels: [],
    hypotheses: [],
    verifiedFields: [],
    knowledge: ownerHours,
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as BusinessProfile;

  const questions = [
    { id: 'q1', question: 'מה שעות הפעילות?', reason: '', priority: 'high' as const },
    { id: 'q2', question: 'מה טווח המחירים?', reason: '', priority: 'high' as const },
    { id: 'q3', question: 'מה המטרה העסקית לשנה הקרובה?', reason: '', priority: 'low' as const },
  ];

  it('shows hours from knowledge, gaps, coverage and only unanswered questions', () => {
    const view = recordFromProfile(profile, { understanding: undefined as never, questions });
    expect(view.sections.hours[0]).toMatchObject({ value: 'א׳–ה׳ 08:00–16:00', sourceLabel: 'אישרת' });
    expect(view.knowledgeGaps).not.toContain('openingHours');
    expect(view.knowledgeGaps[0]).toBe('pricing');
    expect(view.knowledgeCoverage).toBeCloseTo(1 / 9);
    expect(view.questions.map((q) => q.id)).toEqual(['q2', 'q3']);
  });

  it('reads the draft knowledge from setup before approval', () => {
    const view = recordFromSetup({
      businessReport: { knowledge: ownerHours, questions },
    } as never);
    expect(view.knowledge.openingHours?.value.text).toBe('א׳–ה׳ 08:00–16:00');
    expect(view.questions).toHaveLength(2);
  });
});
