import {
  BusinessProfile,
  ChannelType,
  Engine,
  EngineResult,
  InsightDraft,
  InsightEngineInput,
  InsightEngineOutput,
} from '@kodem/contracts';

export type { InsightEngineInput, InsightEngineOutput } from '@kodem/contracts';

/** Stable rule ids; the recommendation engine keys on these. */
export const INSIGHT_KEYS = {
  profileUnderstood: 'profile_understood',
  noMessagingChannel: 'no_messaging_channel',
  missingContact: 'missing_contact',
  missingHours: 'missing_hours',
  missingPricing: 'missing_pricing',
  thinKnowledge: 'thin_knowledge',
  noGoogleBusiness: 'no_google_business',
  agentActivity: 'agent_activity',
} as const;

export type InsightKey = (typeof INSIGHT_KEYS)[keyof typeof INSIGHT_KEYS];

/** The WOW flow shows 3–5 insights. */
export const MAX_INSIGHTS = 5;

const MESSAGING_CHANNELS: readonly ChannelType[] = [
  'whatsapp',
  'instagram',
  'facebook_messenger',
  'telegram',
];

function draft(
  key: InsightKey,
  title: string,
  what: string,
  why: string,
  confidence: number,
  data: Record<string, unknown> = {},
): InsightDraft {
  return { key, title, what, why, confidence, supportingData: { key, ...data } };
}

function hasGoogleBusiness(profile: BusinessProfile): boolean {
  return profile.socialProfiles.some((url) =>
    /google\.[a-z.]+\/maps|business\.google\.com|g\.page|maps\.app\.goo\.gl/i.test(url),
  );
}

/** Knowledge topics the agent most needs to answer customers. */
function missingKnowledge(profile: BusinessProfile): string[] {
  const k = profile.knowledge;
  const missing: string[] = [];
  if (!k?.openingHours) missing.push('שעות פעילות');
  if (!k?.pricing.length && !k?.priceRange) missing.push('מחירים');
  if (!k?.faqs.length) missing.push('שאלות נפוצות');
  if (!k?.serviceAreas.length) missing.push('אזורי שירות');
  if (!k?.paymentMethods.length) missing.push('אמצעי תשלום');
  if (!k?.policies.length) missing.push('מדיניות');
  return missing;
}

/**
 * Deterministic Hebrew insights from the business profile, its knowledge and
 * connected channels. The first insight always reflects what Kodem already
 * understood; the rest point at what blocks the AI agent from answering.
 */
export class InsightEngine
  implements Engine<InsightEngineInput, InsightEngineOutput>
{
  readonly name = 'insight';

  async run(
    input: InsightEngineInput,
  ): Promise<EngineResult<InsightEngineOutput>> {
    const { profile } = input;
    const insights: InsightDraft[] = [];
    const offer = [...profile.services, ...profile.products];

    insights.push(
      draft(
        INSIGHT_KEYS.profileUnderstood,
        `הבנו את ${profile.name}`,
        [
          profile.industry ? `תחום: ${profile.industry}.` : '',
          offer.length
            ? `זיהינו ${offer.length} שירותים ומוצרים, ביניהם ${offer.slice(0, 3).join(', ')}.`
            : 'עדיין לא זיהינו שירותים או מוצרים.',
        ]
          .filter(Boolean)
          .join(' '),
        'זה הבסיס שממנו הסוכן עונה ללקוחות שלכם.',
        profile.confidenceScore ?? 0.8,
        { industry: profile.industry, services: offer.slice(0, 10) },
      ),
    );

    const activity = input.agentActivity;
    if (activity && activity.conversations > 0) {
      const handled = activity.conversations - activity.handoffs;
      insights.push(
        draft(
          INSIGHT_KEYS.agentActivity,
          `הסוכן ענה ל-${activity.conversations} לקוחות השבוע`,
          [
            `${activity.replies} תשובות ב-${activity.days} הימים האחרונים.`,
            activity.leads ? `נפתחו ${activity.leads} לידים.` : '',
            activity.handoffs ? `${activity.handoffs} שיחות הועברו אליכם כי לסוכן לא היה מידע מתאים.` : '',
          ]
            .filter(Boolean)
            .join(' '),
          handled > 0
            ? `${handled} לקוחות קיבלו תשובה בלי שהייתם צריכים לענות בעצמכם.`
            : 'השלמת ידע על העסק תאפשר לסוכן לענות בעצמו על יותר שאלות.',
          0.99,
          { ...activity },
        ),
      );
    }

    const connected = input.connectedChannels ?? [];
    if (!connected.some((c) => MESSAGING_CHANNELS.includes(c))) {
      insights.push(
        draft(
          INSIGHT_KEYS.noMessagingChannel,
          'לקוחות שכותבים לכם מחכים לתשובה',
          'אף ערוץ שיחה (WhatsApp, ‏Instagram, ‏Messenger או Telegram) לא מחובר עדיין לקודם.',
          'בלי ערוץ מחובר הסוכן לא יכול לענות ללקוחות ולפתוח עבורכם לידים.',
          0.95,
          { connectedChannels: connected },
        ),
      );
    }

    if (profile.phones.length === 0 && profile.emails.length === 0) {
      insights.push(
        draft(
          INSIGHT_KEYS.missingContact,
          'לא מצאנו דרך ליצור איתכם קשר',
          'באתר ובפרופילים לא מופיעים טלפון או אימייל.',
          'לקוחות שלא מוצאים איך לפנות פשוט עוברים למתחרים.',
          0.85,
        ),
      );
    }

    const missing = missingKnowledge(profile);
    if (missing.includes('שעות פעילות')) {
      insights.push(
        draft(
          INSIGHT_KEYS.missingHours,
          'שעות הפעילות לא ידועות',
          'לא מצאנו שעות פעילות באתר או ב-Google.',
          '"מתי אתם פתוחים?" היא מהשאלות הנפוצות ביותר. בלי התשובה הסוכן יעביר אותה אליכם.',
          0.9,
        ),
      );
    }
    if (missing.includes('מחירים')) {
      insights.push(
        draft(
          INSIGHT_KEYS.missingPricing,
          'אין מידע על מחירים',
          'לא מצאנו מחירון או טווח מחירים.',
          'לקוחות שואלים "כמה זה עולה?" כבר בהודעה הראשונה. טווח מחירים משוער מספיק כדי לענות.',
          0.85,
        ),
      );
    }
    const otherGaps = missing.filter((m) => m !== 'שעות פעילות' && m !== 'מחירים');
    if (otherGaps.length >= 3) {
      insights.push(
        draft(
          INSIGHT_KEYS.thinKnowledge,
          'לסוכן חסר ידע כדי לענות לבד',
          `חסר מידע על ${otherGaps.join(', ')}.`,
          'כל נושא שתשלימו הוא עוד שאלה שהסוכן עונה עליה בלי לערב אתכם.',
          0.8,
          { missing: otherGaps },
        ),
      );
    }

    if (!hasGoogleBusiness(profile)) {
      insights.push(
        draft(
          INSIGHT_KEYS.noGoogleBusiness,
          'לא מצאנו פרופיל Google Business',
          'העסק לא מופיע עם פרופיל עסקי ב-Google, או שלא הצלחנו לקשר אליו.',
          'רוב הלקוחות המקומיים מחפשים בגוגל לפני שהם פונים.',
          0.7,
        ),
      );
    }

    return { success: true, data: { insights: insights.slice(0, MAX_INSIGHTS) } };
  }
}

export const insightEngine = new InsightEngine();
