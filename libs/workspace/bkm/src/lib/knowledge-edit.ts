import type {
  BusinessKnowledge,
  KnowledgeTopic,
  KnowledgeValue,
  PriceItem,
} from '@kodem/contracts';

/*
 * Owner edits on the WOW screen and in settings. Anything the owner touches
 * becomes source "user", verified, so discovery never overwrites it again.
 */

export function ownerValue<T>(value: T, now = new Date().toISOString()): KnowledgeValue<T> {
  return { value, source: 'user', confidence: 1, verified: true, updatedAt: now };
}

/** Keep the value, mark it confirmed by the owner. */
export function confirmValue<T>(item: KnowledgeValue<T>, now = new Date().toISOString()): KnowledgeValue<T> {
  return { ...item, verified: true, confidence: 1, updatedAt: now };
}

/** Split a free-text list answer: commas, Hebrew comma, semicolons, new lines, " ו" between words is kept. */
export function splitList(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[,،;\n]/)
        .map((part) => part.trim())
        .filter((part) => part.length >= 2),
    ),
  ];
}

/** "120", "120-180", "₪250 – 400" -> range; undefined when no number. */
export function parsePriceText(text: string): Pick<PriceItem, 'priceFrom' | 'priceTo'> | undefined {
  const numbers = (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? [])
    .map((n) => Number(n.replace(/,/g, '')))
    .filter((n) => Number.isFinite(n));
  if (numbers.length === 0) return undefined;
  const [from, to] = numbers;
  return to !== undefined && to !== from ? { priceFrom: from, priceTo: to } : { priceFrom: from };
}

export function formatPrice(item: Pick<PriceItem, 'priceFrom' | 'priceTo' | 'currency'>): string {
  const symbol = item.currency === 'ILS' ? '₪' : `${item.currency} `;
  if (item.priceFrom === undefined) return '';
  return item.priceTo !== undefined
    ? `${symbol}${item.priceFrom}–${item.priceTo}`
    : `${symbol}${item.priceFrom}`;
}

/** Topics a short free-text answer can fill. FAQ needs question + answer pairs, so it is not one. */
export const ANSWERABLE_TOPICS: readonly KnowledgeTopic[] = [
  'openingHours',
  'pricing',
  'serviceAreas',
  'paymentMethods',
  'policies',
  'targetAudience',
  'advantages',
  'tone',
];

/**
 * Apply the owner's free-text answer to a gap question. Empty answers change
 * nothing. List topics append; single-value topics replace.
 */
export function answerGap(
  knowledge: BusinessKnowledge,
  topic: KnowledgeTopic,
  answer: string,
  now = new Date().toISOString(),
): BusinessKnowledge {
  const text = answer.trim();
  if (!text) return knowledge;
  const own = <T>(value: T) => ownerValue(value, now);

  switch (topic) {
    case 'openingHours':
      return { ...knowledge, openingHours: own({ text }) };
    case 'pricing':
      // A free answer is a price range ("150–300 ₪ לטיפול"), not an itemized list.
      return { ...knowledge, priceRange: own(text) };
    case 'serviceAreas':
      return { ...knowledge, serviceAreas: [...knowledge.serviceAreas, ...splitList(text).map(own)] };
    case 'paymentMethods':
      return { ...knowledge, paymentMethods: [...knowledge.paymentMethods, ...splitList(text).map(own)] };
    case 'advantages':
      return { ...knowledge, advantages: [...knowledge.advantages, ...splitList(text).map(own)] };
    case 'policies':
      return { ...knowledge, policies: [...knowledge.policies, own({ kind: 'other' as const, text })] };
    case 'targetAudience':
      return { ...knowledge, targetAudience: own(text) };
    case 'tone':
      return { ...knowledge, tone: own(text) };
    case 'faqs':
      return knowledge;
  }
}
