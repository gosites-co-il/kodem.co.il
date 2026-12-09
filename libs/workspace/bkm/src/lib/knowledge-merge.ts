import type {
  BusinessKnowledge,
  KnowledgeSource,
  KnowledgeTopic,
  KnowledgeValue,
  PolicyItem,
  PriceItem,
  FaqItem,
} from '@kodem/contracts';

/**
 * How much each source is trusted when two values compete. The owner always
 * wins; official connections beat what we read from public pages; AI is last.
 */
const SOURCE_RANK: Record<KnowledgeSource, number> = {
  user: 6,
  google_business: 5,
  schema_org: 4,
  facebook: 3,
  instagram: 3,
  website: 2,
  ai: 1,
};

/** True when `candidate` should replace `current`. Verified values are never replaced by unverified ones. */
export function shouldReplace<T>(
  current: KnowledgeValue<T>,
  candidate: KnowledgeValue<T>,
): boolean {
  if (current.verified !== candidate.verified) return candidate.verified;
  const byRank = SOURCE_RANK[candidate.source] - SOURCE_RANK[current.source];
  if (byRank !== 0) return byRank > 0;
  // Same source and trust level: the newer reading wins unless it is less sure.
  return candidate.confidence >= current.confidence;
}

function pick<T>(
  current: KnowledgeValue<T> | undefined,
  candidate: KnowledgeValue<T> | undefined,
): KnowledgeValue<T> | undefined {
  if (!current) return candidate;
  if (!candidate) return current;
  return shouldReplace(current, candidate) ? candidate : current;
}

export function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[?!.,:;"'׳״()\-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function mergeList<T>(
  current: KnowledgeValue<T>[],
  incoming: KnowledgeValue<T>[],
  keyOf: (value: T) => string,
): KnowledgeValue<T>[] {
  const merged = new Map<string, KnowledgeValue<T>>();
  for (const item of current) merged.set(keyOf(item.value), item);
  for (const item of incoming) {
    const key = keyOf(item.value);
    const existing = merged.get(key);
    merged.set(key, existing ? (pick(existing, item) ?? item) : item);
  }
  return [...merged.values()];
}

const stringKey = (value: string) => normalizeKey(value);
const priceKey = (value: PriceItem) => normalizeKey(value.item);
const faqKey = (value: FaqItem) => normalizeKey(value.question);
const policyKey = (value: PolicyItem) => `${value.kind}:${normalizeKey(value.text)}`;

/**
 * Merge newly discovered or entered knowledge into what is stored. Items are
 * matched by a normalized key (price item, FAQ question, area name...); on a
 * match the more trusted value wins (see shouldReplace). Lead fields are owner
 * settings and always come from `current`.
 */
export function mergeKnowledge(
  current: BusinessKnowledge,
  incoming: BusinessKnowledge,
): BusinessKnowledge {
  const openingHours = pick(current.openingHours, incoming.openingHours);
  const priceRange = pick(current.priceRange, incoming.priceRange);
  const targetAudience = pick(current.targetAudience, incoming.targetAudience);
  const tone = pick(current.tone, incoming.tone);

  return {
    version: 1,
    ...(openingHours ? { openingHours } : {}),
    serviceAreas: mergeList(current.serviceAreas, incoming.serviceAreas, stringKey),
    pricing: mergeList(current.pricing, incoming.pricing, priceKey),
    ...(priceRange ? { priceRange } : {}),
    faqs: mergeList(current.faqs, incoming.faqs, faqKey),
    policies: mergeList(current.policies, incoming.policies, policyKey),
    ...(targetAudience ? { targetAudience } : {}),
    advantages: mergeList(current.advantages, incoming.advantages, stringKey),
    ...(tone ? { tone } : {}),
    paymentMethods: mergeList(current.paymentMethods, incoming.paymentMethods, stringKey),
    leadFields: current.leadFields,
  };
}

/**
 * Topics the agent cannot answer about yet, most important first. Drives the
 * short gap questions on the WOW screen and "I couldn't answer X" in the chat.
 */
export function knowledgeGaps(knowledge: BusinessKnowledge): KnowledgeTopic[] {
  const gaps: KnowledgeTopic[] = [];
  if (!knowledge.openingHours) gaps.push('openingHours');
  if (!knowledge.pricing.length && !knowledge.priceRange) gaps.push('pricing');
  if (!knowledge.serviceAreas.length) gaps.push('serviceAreas');
  if (!knowledge.faqs.length) gaps.push('faqs');
  if (!knowledge.policies.length) gaps.push('policies');
  if (!knowledge.paymentMethods.length) gaps.push('paymentMethods');
  if (!knowledge.targetAudience) gaps.push('targetAudience');
  if (!knowledge.advantages.length) gaps.push('advantages');
  if (!knowledge.tone) gaps.push('tone');
  return gaps;
}

const ALL_TOPICS = 9;

/** Share of knowledge topics filled, 0..1. The "how well do we know you" number on the WOW screen. */
export function knowledgeCoverage(knowledge: BusinessKnowledge): number {
  return (ALL_TOPICS - knowledgeGaps(knowledge).length) / ALL_TOPICS;
}

/** Words that tie an owner question to a knowledge topic (Hebrew and English). */
const TOPIC_WORDS: Partial<Record<KnowledgeTopic, RegExp>> = {
  openingHours: /שעות|פתוח|פעילות|hours|open/i,
  pricing: /מחיר|עלות|עולה|תמחור|price|cost/i,
  serviceAreas: /אזור|ערים|עיר|מגיעים|area|cities|location/i,
  paymentMethods: /תשלום|אשראי|ביט|payment/i,
  policies: /משלוח|החזר|ביטול|אחריות|מדיניות|shipping|return|cancel|refund|policy/i,
  faqs: /שאלות נפוצות|faq/i,
  targetAudience: /קהל|לקוח(ות)? (יעד|אידיאלי)|audience/i,
  advantages: /מייחד|יתרון|בידול|advantage|unique/i,
  tone: /טון|סגנון|שפה|tone|voice/i,
};

/**
 * Drop owner questions that the knowledge already answers ("מה שעות הפעילות?"
 * when hours were found). Questions about anything else are kept.
 */
export function filterAnsweredQuestions<Q extends { question: string }>(
  questions: Q[],
  knowledge: BusinessKnowledge,
): Q[] {
  const gaps = new Set(knowledgeGaps(knowledge));
  return questions.filter((q) => {
    const topic = (Object.keys(TOPIC_WORDS) as KnowledgeTopic[]).find((t) =>
      TOPIC_WORDS[t]?.test(q.question),
    );
    return !topic || gaps.has(topic);
  });
}
