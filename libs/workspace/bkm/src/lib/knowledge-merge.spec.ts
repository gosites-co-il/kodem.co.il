import {
  emptyBusinessKnowledge,
  parseBusinessKnowledge,
  type BusinessKnowledge,
  type KnowledgeSource,
  type KnowledgeValue,
} from '@kodem/contracts';
import {
  knowledgeCoverage,
  knowledgeGaps,
  mergeKnowledge,
  shouldReplace,
} from './knowledge-merge';

function kv<T>(
  value: T,
  source: KnowledgeSource,
  confidence = 0.7,
  verified = false,
): KnowledgeValue<T> {
  return { value, source, confidence, verified };
}

function knowledge(patch: Partial<BusinessKnowledge>): BusinessKnowledge {
  return { ...emptyBusinessKnowledge(), ...patch };
}

describe('shouldReplace', () => {
  it('never replaces a verified value with an unverified one', () => {
    const owner = kv('א׳-ה׳ 9:00-18:00', 'user', 1, true);
    const google = kv('א׳-ה׳ 8:00-20:00', 'google_business', 0.95);
    expect(shouldReplace(owner, google)).toBe(false);
    expect(shouldReplace(google, owner)).toBe(true);
  });

  it('prefers more trusted sources, then higher confidence', () => {
    expect(shouldReplace(kv('x', 'ai', 0.9), kv('y', 'website', 0.4))).toBe(true);
    expect(shouldReplace(kv('x', 'google_business'), kv('y', 'website', 1))).toBe(false);
    expect(shouldReplace(kv('x', 'website', 0.8), kv('y', 'website', 0.5))).toBe(false);
  });
});

describe('mergeKnowledge', () => {
  it('matches list items by normalized key and keeps the more trusted one', () => {
    const current = knowledge({
      faqs: [kv({ question: 'יש חניה?', answer: 'כן, ברחוב' }, 'website')],
      serviceAreas: [kv('תל אביב', 'website')],
    });
    const incoming = knowledge({
      faqs: [
        kv({ question: 'יש חניה', answer: 'חניון צמוד בחינם' }, 'user', 1, true),
        kv({ question: 'אפשר להגיע עם כלב?', answer: 'כן' }, 'ai'),
      ],
      serviceAreas: [kv('  תל   אביב ', 'ai'), kv('רמת גן', 'ai')],
    });

    const merged = mergeKnowledge(current, incoming);

    expect(merged.faqs).toHaveLength(2);
    expect(merged.faqs[0].value.answer).toBe('חניון צמוד בחינם');
    expect(merged.serviceAreas.map((a) => a.value)).toEqual(['תל אביב', 'רמת גן']);
    expect(merged.serviceAreas[0].source).toBe('website');
  });

  it('keeps the owner lead-field settings', () => {
    const current = knowledge({ leadFields: [{ key: 'phone', required: true }] });
    const merged = mergeKnowledge(current, emptyBusinessKnowledge());
    expect(merged.leadFields).toEqual([{ key: 'phone', required: true }]);
  });
});

describe('knowledgeGaps', () => {
  it('lists every topic for empty knowledge, hours first', () => {
    const gaps = knowledgeGaps(emptyBusinessKnowledge());
    expect(gaps[0]).toBe('openingHours');
    expect(gaps).toHaveLength(9);
    expect(knowledgeCoverage(emptyBusinessKnowledge())).toBe(0);
  });

  it('treats a price range as covering pricing', () => {
    const k = knowledge({ priceRange: kv('200-400 ₪', 'schema_org') });
    expect(knowledgeGaps(k)).not.toContain('pricing');
  });
});

describe('parseBusinessKnowledge', () => {
  it('drops malformed items instead of trusting them', () => {
    const parsed = parseBusinessKnowledge({
      openingHours: {
        value: {
          text: 'א׳-ה׳ 9-18',
          entries: [
            { days: ['sun', 'mon', 'xyz'], opens: '09:00', closes: '18:00' },
            { days: ['fri'], opens: '9am', closes: '13:00' },
          ],
        },
        source: 'schema_org',
        confidence: 5,
      },
      pricing: [
        { value: { item: 'תספורת', priceFrom: 120 }, source: 'website' },
        { value: { priceFrom: 1 }, source: 'website' },
        { value: { item: 'צבע' }, source: 'unknown-source' },
      ],
      faqs: 'not a list',
      leadFields: [{ key: 'phone', required: true }, { key: 'phone' }, { key: 'nope' }],
    });

    expect(parsed.openingHours?.confidence).toBe(1);
    expect(parsed.openingHours?.value.entries).toEqual([
      { days: ['sun', 'mon'], opens: '09:00', closes: '18:00' },
    ]);
    expect(parsed.pricing).toHaveLength(1);
    expect(parsed.pricing[0].value).toEqual({ item: 'תספורת', priceFrom: 120, currency: 'ILS' });
    expect(parsed.faqs).toEqual([]);
    expect(parsed.leadFields).toEqual([{ key: 'phone', required: true }]);
  });

  it('returns empty knowledge with default lead fields for junk', () => {
    expect(parseBusinessKnowledge(null)).toEqual(emptyBusinessKnowledge());
    expect(parseBusinessKnowledge('{}').leadFields.length).toBeGreaterThan(0);
  });
});
