import { emptyBusinessKnowledge, type AgentTurnInput } from '@kodem/contracts';
import { unknownNumbers } from './grounding';

const own = <T>(value: T) => ({ value, source: 'user' as const, confidence: 1, verified: true });

const input: AgentTurnInput = {
  business: { name: 'מספרת דנה', services: ['תספורת'], phones: ['03-5555555'], emails: [], addresses: ['הרצל 12, חיפה'] },
  knowledge: {
    ...emptyBusinessKnowledge(),
    openingHours: own({ text: 'א׳–ה׳ 9–18, ו׳ 08:30-13:00' }),
    pricing: [own({ item: 'תספורת', priceFrom: 1200, priceTo: 1500, currency: 'ILS' })],
    policies: [own({ kind: 'cancellation' as const, text: 'ביטול עד 24 שעות לפני' })],
  },
  history: [],
  message: 'אנחנו 3 אנשים, אפשר ב-22:00 ב-50 ₪? הטלפון שלי 052-123-4567',
};

describe('unknownNumbers', () => {
  it.each([
    'תספורת עולה ₪1,200–1,500',
    'המחיר מתחיל ב-1200 ש"ח',
    'פתוחים עד 18:00',
    'פתוחים מ-09:00 עד 18',
    'ביום שישי מ-8:30',
    'אפשר להתקשר: +972 3-555-5555',
    'נחזור אליך למספר 0521234567',
    'אפשר לבטל עד 24 שעות לפני',
    'אנחנו בהרצל 12',
    '1. תספורת\n2. צבע',
    'שלום, במה אפשר לעזור?',
  ])('accepts what the business knows: %s', (reply) => {
    expect(unknownNumbers(reply, input, 'answer')).toEqual([]);
  });

  it.each([
    ['תספורת עולה 150 ₪', '150'],
    ['פתוחים עד 20:00', '20:00'],
    ['התקשרו 03-6666666', '036666666'],
    ['זה לוקח 45 דקות', '45'],
    // Known numbers, but of another kind.
    ['תספורת עולה 18 ש״ח', '18'],
    // The customer said it, the business did not.
    ['כן, פתוחים ב-22:00', '22:00'],
    ['כן, זה עולה ₪50', '50'],
  ])('reports what it does not: %s', (reply, number) => {
    expect(unknownNumbers(reply, input, 'answer')).toEqual([number]);
  });

  it('lets a clarifying question repeat a plain number the customer wrote, but not a time or a price', () => {
    expect(unknownNumbers('אז 3 אנשים, נכון?', input, 'social')).toEqual([]);
    expect(unknownNumbers('אז 3 אנשים, נכון?', input, 'answer')).toEqual(['3']);
    expect(unknownNumbers('מצוין, ב-22:00', input, 'social')).toEqual(['22:00']);
  });
});
