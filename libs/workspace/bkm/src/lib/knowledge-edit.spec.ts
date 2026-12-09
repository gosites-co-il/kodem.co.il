import { emptyBusinessKnowledge } from '@kodem/contracts';
import { knowledgeGaps, mergeKnowledge, filterAnsweredQuestions } from './knowledge-merge';
import {
  answerGap,
  confirmValue,
  formatPrice,
  parsePriceText,
  splitList,
} from './knowledge-edit';

const NOW = '2026-12-09T10:00:00.000Z';

describe('answerGap', () => {
  it('fills single-value topics as owner-verified', () => {
    const k = answerGap(emptyBusinessKnowledge(), 'openingHours', ' א׳–ה׳ 9–18 ', NOW);
    expect(k.openingHours).toEqual({
      value: { text: 'א׳–ה׳ 9–18' },
      source: 'user',
      confidence: 1,
      verified: true,
      updatedAt: NOW,
    });
    expect(knowledgeGaps(k)).not.toContain('openingHours');
  });

  it('splits list answers and stores a pricing answer as a range', () => {
    let k = answerGap(emptyBusinessKnowledge(), 'serviceAreas', 'תל אביב, רמת גן\nגבעתיים', NOW);
    k = answerGap(k, 'pricing', '150–300 ₪ לטיפול', NOW);
    expect(k.serviceAreas.map((a) => a.value)).toEqual(['תל אביב', 'רמת גן', 'גבעתיים']);
    expect(k.priceRange?.value).toBe('150–300 ₪ לטיפול');
  });

  it('ignores empty answers', () => {
    const k = emptyBusinessKnowledge();
    expect(answerGap(k, 'tone', '   ')).toBe(k);
  });

  it('survives a later discovery merge', () => {
    const owner = answerGap(emptyBusinessKnowledge(), 'openingHours', 'א׳–ה׳ 8–16', NOW);
    const discovered = {
      ...emptyBusinessKnowledge(),
      openingHours: { value: { text: 'א׳–ה׳ 9–18' }, source: 'google_business' as const, confidence: 0.95, verified: false },
    };
    expect(mergeKnowledge(owner, discovered).openingHours?.value.text).toBe('א׳–ה׳ 8–16');
  });
});

describe('helpers', () => {
  it('confirms a value without changing it', () => {
    const item = { value: 'x', source: 'ai' as const, confidence: 0.5, verified: false };
    expect(confirmValue(item, NOW)).toEqual({ ...item, confidence: 1, verified: true, updatedAt: NOW });
  });

  it('parses and formats prices', () => {
    expect(parsePriceText('₪250 – 400')).toEqual({ priceFrom: 250, priceTo: 400 });
    expect(parsePriceText('1,200')).toEqual({ priceFrom: 1200 });
    expect(parsePriceText('בהתאמה')).toBeUndefined();
    expect(formatPrice({ priceFrom: 250, priceTo: 400, currency: 'ILS' })).toBe('₪250–400');
  });

  it('splits and dedupes lists', () => {
    expect(splitList('מזומן, אשראי;ביט, אשראי')).toEqual(['מזומן', 'אשראי', 'ביט']);
  });

  it('drops owner questions the knowledge answers', () => {
    const k = answerGap(emptyBusinessKnowledge(), 'openingHours', 'א׳–ה׳ 8–16', NOW);
    const questions = [{ question: 'מה שעות הפעילות?' }, { question: 'מה המטרה לשנה הקרובה?' }];
    expect(filterAnsweredQuestions(questions, k)).toEqual([{ question: 'מה המטרה לשנה הקרובה?' }]);
  });
});
