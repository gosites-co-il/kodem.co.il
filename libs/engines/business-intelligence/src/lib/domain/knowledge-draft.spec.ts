import type { AiUnderstandingOutput, BusinessFact } from '@kodem/contracts';
import { buildKnowledgeDraft } from './knowledge-draft';

function fact(
  field: BusinessFact['field'],
  value: unknown,
  source: BusinessFact['source'] = 'schema.org',
  confidence = 0.8,
): BusinessFact {
  return { field, value, source, confidence, verified: true, timestamp: new Date(), assetId: 'a1' };
}

const aiOutput = {
  businessSummary: 's',
  industry: 'i',
  businessModel: 'm',
  targetAudience: 'נשים בתל אביב',
  competitiveAdvantages: ['יחס אישי'],
  brandVoice: 'חם ואישי',
  knowledge: {
    openingHours: 'א׳–ה׳ 10:00–20:00',
    faqs: [
      { question: 'יש חניה?', answer: 'כן' },
      { question: 'missing answer' },
    ],
    policies: [{ kind: 'shipping', text: 'משלוח חינם מעל 200 ₪.' }],
    pricing: 'not a list',
  },
} as unknown as AiUnderstandingOutput;

describe('buildKnowledgeDraft', () => {
  it('prefers page evidence for hours and keeps the structured entries', () => {
    const k = buildKnowledgeDraft(
      [
        fact('openingHours', 'א׳–ה׳ 09:00–18:00'),
        fact('openingHoursSpec', [
          { days: ['sun', 'mon', 'tue', 'wed', 'thu'], opens: '09:00', closes: '18:00' },
        ]),
      ],
      aiOutput,
    );
    expect(k.openingHours?.value.text).toBe('א׳–ה׳ 09:00–18:00');
    expect(k.openingHours?.value.entries).toHaveLength(1);
    expect(k.openingHours?.source).toBe('schema_org');
    // schema "verified" is not owner confirmation
    expect(k.openingHours?.verified).toBe(false);
  });

  it('falls back to AI hours, and drops malformed AI items', () => {
    const k = buildKnowledgeDraft([], aiOutput);
    expect(k.openingHours).toMatchObject({ value: { text: 'א׳–ה׳ 10:00–20:00' }, source: 'ai' });
    expect(k.faqs).toHaveLength(1);
    expect(k.pricing).toEqual([]);
    expect(k.targetAudience?.value).toBe('נשים בתל אביב');
    expect(k.advantages.map((a) => a.value)).toEqual(['יחס אישי']);
    expect(k.tone?.value).toBe('חם ואישי');
  });

  it('replaces a page excerpt with the AI summary of the same policy kind', () => {
    const k = buildKnowledgeDraft(
      [
        fact('policies', [{ kind: 'shipping', text: 'מדיניות משלוחים ... טקסט ארוך' }], 'website', 0.6),
        fact('policies', [{ kind: 'returns', text: 'החזרה תוך 14 יום' }], 'website', 0.6),
      ],
      aiOutput,
    );
    expect(k.policies.map((p) => [p.value.kind, p.source])).toEqual([
      ['returns', 'website'],
      ['shipping', 'ai'],
    ]);
  });

  it('builds empty knowledge with default lead fields when nothing was found', () => {
    const k = buildKnowledgeDraft([], null);
    expect(k.faqs).toEqual([]);
    expect(k.leadFields.length).toBeGreaterThan(0);
  });
});
