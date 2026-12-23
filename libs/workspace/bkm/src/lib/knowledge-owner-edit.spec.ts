import {
  emptyBusinessKnowledge,
  parseBusinessKnowledge,
  type BusinessKnowledge,
  type KnowledgeSource,
  type KnowledgeValue,
} from '@kodem/contracts';
import { mergeKnowledge } from './knowledge-merge';
import { applyOwnerEdit, approveKnowledge } from './knowledge-owner-edit';

const NOW = '2026-12-23T10:00:00.000Z';

function kv<T>(value: T, source: KnowledgeSource = 'website', verified = false): KnowledgeValue<T> {
  return { value, source, confidence: 0.7, verified };
}

function knowledge(patch: Partial<BusinessKnowledge>): BusinessKnowledge {
  return { ...emptyBusinessKnowledge(), ...patch };
}

const cut = (priceFrom: number) => ({ item: 'תספורת', priceFrom, currency: 'ILS' });

describe('applyOwnerEdit', () => {
  it('makes a changed or new value the owner\'s, whatever source the client claims', () => {
    const stored = knowledge({ pricing: [kv(cut(100))] });
    const sent = knowledge({ pricing: [kv(cut(120), 'website')], serviceAreas: [kv('חיפה', 'ai')] });
    const next = applyOwnerEdit(stored, sent, NOW);
    expect(next.pricing[0]).toEqual({ value: cut(120), source: 'user', confidence: 1, verified: true, updatedAt: NOW });
    expect(next.serviceAreas[0]).toMatchObject({ value: 'חיפה', source: 'user', verified: true });
  });

  it('keeps untouched values as they were, and confirms only what the owner confirmed', () => {
    const stored = knowledge({ serviceAreas: [kv('חיפה'), kv('עכו')], tone: kv('חם') });
    const sent = knowledge({ serviceAreas: [kv('חיפה', 'website', true), kv('עכו')], tone: kv('חם') });
    const next = applyOwnerEdit(stored, sent, NOW);
    expect(next.serviceAreas.map((a) => [a.source, a.verified])).toEqual([
      ['website', true],
      ['website', false],
    ]);
    expect(next.tone).toEqual(stored.tone);
  });

  it('keeps the last of two items with the same name', () => {
    const next = applyOwnerEdit(knowledge({}), knowledge({ pricing: [kv(cut(100)), kv(cut(150))] }), NOW);
    expect(next.pricing.map((p) => p.value.priceFrom)).toEqual([150]);
  });

  it('never changes the lead fields', () => {
    const stored = knowledge({ leadFields: [{ key: 'email', required: true }] });
    expect(applyOwnerEdit(stored, knowledge({}), NOW).leadFields).toEqual(stored.leadFields);
  });
});

describe('what the owner removed', () => {
  const stored = knowledge({
    openingHours: kv({ text: 'א׳–ה׳ 9–18' }, 'google_business'),
    pricing: [kv(cut(100))],
  });
  const removed = parseBusinessKnowledge(JSON.parse(JSON.stringify(applyOwnerEdit(stored, knowledge({}), NOW))));

  it('does not come back in the next sync', () => {
    const next = mergeKnowledge(removed, stored);
    expect(next.openingHours).toBeUndefined();
    expect(next.pricing).toEqual([]);
    expect(mergeKnowledge(next, stored).pricing).toEqual([]);
  });

  it('includes the old name of a renamed item', () => {
    const renamed = applyOwnerEdit(stored, knowledge({ pricing: [kv({ ...cut(100), item: 'תספורת גבר' })] }), NOW);
    expect(mergeKnowledge(renamed, stored).pricing.map((p) => p.value.item)).toEqual(['תספורת גבר']);
  });

  it('comes back when the owner adds it again, and syncs do not replace it', () => {
    const again = applyOwnerEdit(removed, knowledge({ pricing: [kv(cut(90))] }), NOW);
    expect(mergeKnowledge(again, stored).pricing.map((p) => p.value.priceFrom)).toEqual([90]);
  });

  it('comes back when the owner confirms it in onboarding', () => {
    const next = mergeKnowledge(removed, knowledge({ pricing: [kv(cut(100), 'website', true)] }));
    expect(next.pricing).toHaveLength(1);
    expect(next.removed).toEqual(['openingHours']);
  });

  it('does not block other items', () => {
    const next = mergeKnowledge(removed, knowledge({ pricing: [kv({ ...cut(80), item: 'צבע' })] }));
    expect(next.pricing.map((p) => p.value.item)).toEqual(['צבע']);
  });
});

describe('approveKnowledge', () => {
  const approved = knowledge({
    pricing: [kv(cut(120), 'user', true)],
    serviceAreas: [kv('חיפה', 'user', true)],
    leadFields: [{ key: 'email', required: true }],
    removed: ['tone'],
  });

  it('saves exactly what was on the screen, without confirming the rest', () => {
    const screen = knowledge({ pricing: approved.pricing, paymentMethods: [kv('ביט')] });
    const next = approveKnowledge(approved, screen);
    expect(next.pricing).toEqual(approved.pricing);
    expect(next.paymentMethods[0].verified).toBe(false);
    expect(next.serviceAreas).toEqual([]);
    expect(next.leadFields).toEqual(approved.leadFields);
  });

  it('remembers what was taken off the screen, now and earlier', () => {
    const next = approveKnowledge(approved, knowledge({ pricing: approved.pricing }));
    expect(next.removed).toEqual(['tone', 'serviceAreas:חיפה']);
  });
});
