import type {
  AiUnderstandingOutput,
  BusinessFact,
  BusinessFactSource,
  BusinessKnowledge,
  KnowledgeSource,
  PolicyItem,
} from '@kodem/contracts';
import { parseBusinessKnowledge } from '@kodem/contracts';

/** Discovery fact sources collapse into the smaller knowledge source taxonomy. */
const SOURCE_MAP: Record<BusinessFactSource, KnowledgeSource> = {
  'schema.org': 'schema_org',
  google_business: 'google_business',
  facebook: 'facebook',
  instagram: 'instagram',
  user_input: 'user',
  ai_extraction: 'ai',
  open_graph: 'website',
  website: 'website',
  linkedin: 'website',
  tiktok: 'website',
  twitter: 'website',
  regex: 'website',
  sitemap: 'website',
  robots: 'website',
  wikipedia: 'website',
  google_search: 'website',
};

/** AI values are drafts: below every page-read value, so any evidence wins. */
const AI_CONFIDENCE = 0.5;

type RawItem = {
  value: unknown;
  source: KnowledgeSource;
  confidence: number;
  verified: boolean;
};

function fromFact(fact: BusinessFact, value: unknown = fact.value): RawItem {
  return {
    value,
    source: SOURCE_MAP[fact.source] ?? 'website',
    confidence: fact.confidence,
    // Discovery "verified" means "official schema node", not owner-confirmed.
    verified: fact.source === 'user_input' && fact.verified,
  };
}

function ai(value: unknown): RawItem {
  return { value, source: 'ai', confidence: AI_CONFIDENCE, verified: false };
}

function factsOf(facts: BusinessFact[], field: BusinessFact['field']): BusinessFact[] {
  return facts.filter((f) => f.field === field);
}

/** One item per element of array-valued facts (pricing, faqs, areas...). */
function listFromFacts(facts: BusinessFact[], field: BusinessFact['field']): RawItem[] {
  return factsOf(facts, field).flatMap((fact) =>
    Array.isArray(fact.value) ? fact.value.map((v) => fromFact(fact, v)) : [],
  );
}

function best(facts: BusinessFact[]): BusinessFact | undefined {
  return [...facts].sort((a, b) => b.confidence - a.confidence)[0];
}

function aiList(value: unknown): RawItem[] {
  return Array.isArray(value) ? value.map(ai) : [];
}

function aiText(value: unknown): RawItem | undefined {
  return typeof value === 'string' && value.trim() ? ai(value.trim()) : undefined;
}

function openingHoursFromFacts(facts: BusinessFact[]): RawItem | undefined {
  const text = best(
    factsOf(facts, 'openingHours').filter(
      (f) => typeof f.value === 'string' && f.value.trim(),
    ),
  );
  if (!text) return undefined;
  const spec = factsOf(facts, 'openingHoursSpec').find(
    (f) => f.source === text.source && f.assetId === text.assetId,
  );
  return fromFact(text, {
    text: text.value,
    ...(Array.isArray(spec?.value) ? { entries: spec.value } : {}),
  });
}

/**
 * Draft BusinessKnowledge from discovery facts plus the AI reading. Duplicates
 * are allowed here: the platform merges the draft into stored knowledge with
 * mergeKnowledge (@kodem/workspace/bkm), which dedupes and ranks by source.
 * The result is passed through parseBusinessKnowledge, so malformed fact or
 * AI values are dropped rather than trusted.
 */
export function buildKnowledgeDraft(
  facts: BusinessFact[],
  aiOutput: AiUnderstandingOutput | null,
): BusinessKnowledge {
  const aiKnowledge = aiOutput?.knowledge ?? {};

  // A page excerpt is a fallback for a policy; the AI's one-line summary of
  // the same kind replaces it.
  const aiPolicies = aiList(aiKnowledge['policies']);
  const aiPolicyKinds = new Set(
    aiPolicies.map((p) => (p.value as Partial<PolicyItem> | null)?.kind).filter(Boolean),
  );
  const pagePolicies = listFromFacts(facts, 'policies').filter(
    (p) => !aiPolicyKinds.has((p.value as Partial<PolicyItem> | null)?.kind),
  );

  const priceRangeFact = best(factsOf(facts, 'priceRange'));
  const aiHours = aiText(aiKnowledge['openingHours']);

  return parseBusinessKnowledge({
    openingHours:
      openingHoursFromFacts(facts) ?? (aiHours ? { ...aiHours, value: { text: aiHours.value } } : undefined),
    serviceAreas: [...listFromFacts(facts, 'serviceAreas'), ...aiList(aiKnowledge['serviceAreas'])],
    pricing: [...listFromFacts(facts, 'pricing'), ...aiList(aiKnowledge['pricing'])],
    priceRange: priceRangeFact ? fromFact(priceRangeFact) : aiText(aiKnowledge['priceRange']),
    faqs: [...listFromFacts(facts, 'faqs'), ...aiList(aiKnowledge['faqs'])],
    policies: [...pagePolicies, ...aiPolicies],
    paymentMethods: [
      ...listFromFacts(facts, 'paymentMethods'),
      ...aiList(aiKnowledge['paymentMethods']),
    ],
    targetAudience: aiText(aiOutput?.targetAudience),
    advantages: aiList(aiOutput?.competitiveAdvantages),
    tone: aiText(aiOutput?.brandVoice),
  });
}
