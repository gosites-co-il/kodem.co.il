import { emptyBusinessKnowledge, type BusinessKnowledge, type KnowledgeValue } from '@kodem/contracts';
import { approvedKnowledge, confirmKnowledge, pendingKnowledge } from './knowledge-approval';

const kv = <T>(value: T, verified = false): KnowledgeValue<T> => ({ value, source: 'website', confidence: 0.7, verified });

const knowledge: BusinessKnowledge = {
  ...emptyBusinessKnowledge(),
  openingHours: kv({ text: '9–18' }),
  tone: kv('חם', true),
  pricing: [kv({ item: 'תספורת', priceFrom: 120, currency: 'ILS' }), kv({ item: 'צבע', priceFrom: 300, currency: 'ILS' }, true)],
  serviceAreas: [kv('חיפה')],
  instructions: kv('דבר בקצרה'),
  removed: ['faqs:יש חניה'],
};

it('keeps only what the owner approved', () => {
  const approved = approvedKnowledge(knowledge);
  expect(approved.openingHours).toBeUndefined();
  expect(approved.instructions).toBeUndefined();
  expect(approved.tone?.value).toBe('חם');
  expect(approved.pricing.map((p) => p.value.item)).toEqual(['צבע']);
  expect(approved.serviceAreas).toEqual([]);
});

it('lists the facts that wait for approval, without the instructions', () => {
  expect(pendingKnowledge(knowledge)).toEqual([
    { id: 'openingHours', topic: 'openingHours', text: '9–18' },
    { id: 'serviceAreas:חיפה', topic: 'serviceAreas', text: 'חיפה' },
    { id: 'pricing:תספורת', topic: 'pricing', text: 'תספורת: ₪120' },
  ]);
});

it('approves chosen facts, or all of them, and never the instructions', () => {
  const one = confirmKnowledge(knowledge, ['pricing:תספורת']);
  expect(one.pricing.every((p) => p.verified)).toBe(true);
  expect(one.openingHours?.verified).toBe(false);
  expect(one.pricing[0]?.source).toBe('website');

  const all = confirmKnowledge(knowledge, pendingKnowledge(knowledge).map((item) => item.id));
  expect(pendingKnowledge(all)).toEqual([]);
  expect(all.instructions?.verified).toBe(false);
  expect(all.removed).toEqual(knowledge.removed);
});
