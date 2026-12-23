import {
  Engine,
  EngineResult,
  InsightDraft,
  RecommendationDraft,
  RecommendationEngineInput,
  RecommendationEngineOutput,
} from '@kodem/contracts';

export type {
  RecommendationEngineInput,
  RecommendationEngineOutput,
} from '@kodem/contracts';

type Rec = Omit<RecommendationDraft, 'priority' | 'isPrimary'>;

/**
 * One action per insight key, in priority order. The first matching key
 * becomes the single primary recommendation; the next two are alternatives.
 */
const ACTIONS: ReadonlyArray<[key: string, rec: Rec]> = [
  [
    'no_messaging_channel',
    {
      action: 'חברו את WhatsApp כדי שהסוכן יוכל לענות ללקוחות',
      rationale:
        'הסוכן כבר מכיר את העסק. אחרי שתחברו ערוץ ותפעילו אותו, הוא יענה להודעות נכנסות ויפתח לידים עם הפרטים שאסף.',
      expectedImpact: 'high',
    },
  ],
  [
    'missing_contact',
    {
      action: 'הוסיפו טלפון או אימייל לפרופיל העסק',
      rationale: 'בלי פרטי קשר הסוכן לא יכול להפנות לקוחות אליכם.',
      expectedImpact: 'high',
    },
  ],
  [
    'missing_hours',
    {
      action: 'הוסיפו שעות פעילות',
      rationale: 'כך הסוכן יענה בעצמו על "מתי אתם פתוחים?".',
      expectedImpact: 'medium',
    },
  ],
  [
    'missing_pricing',
    {
      action: 'הוסיפו טווח מחירים לשירותים העיקריים',
      rationale: 'שאלות מחיר הן הנפוצות ביותר, וטווח משוער מספיק כדי לענות.',
      expectedImpact: 'medium',
    },
  ],
  [
    'thin_knowledge',
    {
      action: 'השלימו את הידע של הסוכן',
      rationale: 'כל נושא שתוסיפו חוסך לכם שיחה שהסוכן היה מעביר אליכם.',
      expectedImpact: 'medium',
    },
  ],
  [
    'no_google_business',
    {
      action: 'קשרו את פרופיל Google Business',
      rationale: 'כך קודם יעדכן את שעות הפעילות והפרטים מהמקור הרשמי.',
      expectedImpact: 'low',
    },
  ],
];

const FALLBACK: Rec = {
  action: 'נסו את הסוכן ושאלו אותו שאלה של לקוח',
  rationale: 'כך תראו מה הוא כבר יודע לענות, ומה כדאי להשלים.',
  expectedImpact: 'medium',
};

function insightKey(insight: InsightDraft): string | undefined {
  const fromData = insight.supportingData['key'];
  return insight.key ?? (typeof fromData === 'string' ? fromData : undefined);
}

export class RecommendationEngine
  implements Engine<RecommendationEngineInput, RecommendationEngineOutput>
{
  readonly name = 'recommendation';

  async run(
    input: RecommendationEngineInput,
  ): Promise<EngineResult<RecommendationEngineOutput>> {
    const keys = new Set(input.insights.map(insightKey).filter(Boolean));
    const matched = ACTIONS.filter(([key]) => keys.has(key)).map(([, rec]) => rec);
    const [primary = FALLBACK, ...rest] = matched;

    return {
      success: true,
      data: {
        primary: { ...primary, priority: 1, isPrimary: true },
        alternatives: rest
          .slice(0, 2)
          .map((rec, i) => ({ ...rec, priority: i + 2, isPrimary: false })),
      },
    };
  }
}

export const recommendationEngine = new RecommendationEngine();
