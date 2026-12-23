/**
 * Business Knowledge: the structured facts the AI agent answers customers
 * from (hours, prices, FAQ, policies...). Every item carries where it came
 * from, how sure we are, and whether the owner confirmed it.
 *
 * Stored as JSON on BusinessProfile.knowledge. Merge and gap logic lives in
 * @kodem/workspace/bkm; this file holds the types and a defensive parser.
 */

export type KnowledgeSource =
  | 'user'
  | 'google_business'
  | 'schema_org'
  | 'facebook'
  | 'instagram'
  | 'website'
  | 'ai';

export const KNOWLEDGE_SOURCES: readonly KnowledgeSource[] = [
  'user',
  'google_business',
  'schema_org',
  'facebook',
  'instagram',
  'website',
  'ai',
];

export interface KnowledgeValue<T> {
  value: T;
  source: KnowledgeSource;
  /** 0..1 */
  confidence: number;
  /** Confirmed by the business owner. Verified items are never overwritten by discovery. */
  verified: boolean;
  /** Page the value was read from, when there is one. */
  sourceUrl?: string;
  /** ISO timestamp of the last change. */
  updatedAt?: string;
}

export type Weekday = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

export const WEEKDAYS: readonly Weekday[] = [
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
];

export interface OpeningHoursEntry {
  days: Weekday[];
  /** "HH:MM", 24h */
  opens: string;
  /** "HH:MM", 24h */
  closes: string;
}

export interface OpeningHours {
  /** Human-readable, as shown to customers. Always present. */
  text: string;
  /** Structured form, when it could be parsed. */
  entries?: OpeningHoursEntry[];
}

export interface PriceItem {
  item: string;
  /** Exact price, or the lower bound of a range. */
  priceFrom?: number;
  priceTo?: number;
  currency: string;
  note?: string;
}

export interface FaqItem {
  question: string;
  answer: string;
}

export type PolicyKind =
  | 'cancellation'
  | 'shipping'
  | 'returns'
  | 'payment'
  | 'warranty'
  | 'booking'
  | 'other';

export const POLICY_KINDS: readonly PolicyKind[] = [
  'cancellation',
  'shipping',
  'returns',
  'payment',
  'warranty',
  'booking',
  'other',
];

export interface PolicyItem {
  kind: PolicyKind;
  text: string;
}

/** What the agent must collect from a customer before a lead is created. */
export type LeadFieldKey =
  | 'name'
  | 'phone'
  | 'email'
  | 'need'
  | 'budget'
  | 'location'
  | 'timing';

export const LEAD_FIELD_KEYS: readonly LeadFieldKey[] = [
  'name',
  'phone',
  'email',
  'need',
  'budget',
  'location',
  'timing',
];

export interface LeadFieldSpec {
  key: LeadFieldKey;
  required: boolean;
}

/** Topics the WOW screen and the agent report as missing. */
export type KnowledgeTopic =
  | 'openingHours'
  | 'serviceAreas'
  | 'pricing'
  | 'faqs'
  | 'policies'
  | 'targetAudience'
  | 'advantages'
  | 'tone'
  | 'paymentMethods';

export interface BusinessKnowledge {
  version: 1;
  openingHours?: KnowledgeValue<OpeningHours>;
  serviceAreas: KnowledgeValue<string>[];
  pricing: KnowledgeValue<PriceItem>[];
  /** Free-text range such as "₪₪" or "200–400 ₪", when no itemized prices exist. */
  priceRange?: KnowledgeValue<string>;
  faqs: KnowledgeValue<FaqItem>[];
  policies: KnowledgeValue<PolicyItem>[];
  targetAudience?: KnowledgeValue<string>;
  advantages: KnowledgeValue<string>[];
  /** How the agent should sound, e.g. "חם ואישי, בגוף ראשון רבים". */
  tone?: KnowledgeValue<string>;
  paymentMethods: KnowledgeValue<string>[];
  /** How the agent should behave. Never a source of facts, and used only once the owner approved it. */
  instructions?: KnowledgeValue<string>;
  leadFields: LeadFieldSpec[];
  /** Keys of items the owner removed or renamed. Discovery and syncs do not bring them back. */
  removed?: string[];
}

export const DEFAULT_LEAD_FIELDS: readonly LeadFieldSpec[] = [
  { key: 'name', required: true },
  { key: 'phone', required: true },
  { key: 'need', required: true },
];

export function emptyBusinessKnowledge(): BusinessKnowledge {
  return {
    version: 1,
    serviceAreas: [],
    pricing: [],
    faqs: [],
    policies: [],
    advantages: [],
    paymentMethods: [],
    leadFields: DEFAULT_LEAD_FIELDS.map((f) => ({ ...f })),
  };
}

// ---------------------------------------------------------------------------
// Defensive parsing. Knowledge is read from a JSON column and written from AI
// output, so nothing is trusted: malformed items are dropped, not cast.
// ---------------------------------------------------------------------------

type Guard<T> = (value: unknown) => T | undefined;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function oneOf<T extends string>(allowed: readonly T[], value: unknown): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const parseOpeningHours: Guard<OpeningHours> = (value) => {
  if (!isRecord(value)) return undefined;
  const t = text(value['text']);
  if (!t) return undefined;
  const entries = Array.isArray(value['entries'])
    ? value['entries'].flatMap((e): OpeningHoursEntry[] => {
        if (!isRecord(e)) return [];
        const days = Array.isArray(e['days'])
          ? e['days'].map((d) => oneOf(WEEKDAYS, d)).filter((d): d is Weekday => !!d)
          : [];
        const opens = text(e['opens']);
        const closes = text(e['closes']);
        if (!days.length || !opens || !closes || !HHMM.test(opens) || !HHMM.test(closes)) {
          return [];
        }
        return [{ days, opens, closes }];
      })
    : [];
  return entries.length ? { text: t, entries } : { text: t };
};

const parsePriceItem: Guard<PriceItem> = (value) => {
  if (!isRecord(value)) return undefined;
  const item = text(value['item']);
  if (!item) return undefined;
  const priceFrom = num(value['priceFrom']);
  const priceTo = num(value['priceTo']);
  const note = text(value['note']);
  return {
    item,
    ...(priceFrom !== undefined ? { priceFrom } : {}),
    ...(priceTo !== undefined ? { priceTo } : {}),
    currency: text(value['currency']) ?? 'ILS',
    ...(note ? { note } : {}),
  };
};

const parseFaq: Guard<FaqItem> = (value) => {
  if (!isRecord(value)) return undefined;
  const question = text(value['question']);
  const answer = text(value['answer']);
  return question && answer ? { question, answer } : undefined;
};

const parsePolicy: Guard<PolicyItem> = (value) => {
  if (!isRecord(value)) return undefined;
  const t = text(value['text']);
  if (!t) return undefined;
  return { kind: oneOf(POLICY_KINDS, value['kind']) ?? 'other', text: t };
};

const parseString: Guard<string> = (value) => text(value);

function parseKnowledgeValue<T>(raw: unknown, inner: Guard<T>): KnowledgeValue<T> | undefined {
  if (!isRecord(raw)) return undefined;
  const value = inner(raw['value']);
  const source = oneOf(KNOWLEDGE_SOURCES, raw['source']);
  if (value === undefined || !source) return undefined;
  const confidence = num(raw['confidence']);
  const sourceUrl = text(raw['sourceUrl']);
  const updatedAt = text(raw['updatedAt']);
  return {
    value,
    source,
    confidence: confidence === undefined ? 0.5 : Math.min(1, Math.max(0, confidence)),
    verified: raw['verified'] === true,
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(updatedAt ? { updatedAt } : {}),
  };
}

function parseList<T>(raw: unknown, inner: Guard<T>): KnowledgeValue<T>[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => parseKnowledgeValue(item, inner))
    .filter((item): item is KnowledgeValue<T> => item !== undefined);
}

function parseLeadFields(raw: unknown): LeadFieldSpec[] {
  if (!Array.isArray(raw)) return DEFAULT_LEAD_FIELDS.map((f) => ({ ...f }));
  const seen = new Set<LeadFieldKey>();
  const fields = raw.flatMap((f): LeadFieldSpec[] => {
    if (!isRecord(f)) return [];
    const key = oneOf(LEAD_FIELD_KEYS, f['key']);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [{ key, required: f['required'] === true }];
  });
  return fields.length ? fields : DEFAULT_LEAD_FIELDS.map((f) => ({ ...f }));
}

/** Parse stored or AI-produced knowledge. Never throws; unknown shapes yield empty knowledge. */
export function parseBusinessKnowledge(raw: unknown): BusinessKnowledge {
  if (!isRecord(raw)) return emptyBusinessKnowledge();
  const openingHours = parseKnowledgeValue(raw['openingHours'], parseOpeningHours);
  const priceRange = parseKnowledgeValue(raw['priceRange'], parseString);
  const targetAudience = parseKnowledgeValue(raw['targetAudience'], parseString);
  const tone = parseKnowledgeValue(raw['tone'], parseString);
  const instructions = parseKnowledgeValue(raw['instructions'], parseString);
  const removed = Array.isArray(raw['removed'])
    ? raw['removed'].filter((key): key is string => typeof key === 'string' && key !== '')
    : [];
  return {
    version: 1,
    ...(openingHours ? { openingHours } : {}),
    serviceAreas: parseList(raw['serviceAreas'], parseString),
    pricing: parseList(raw['pricing'], parsePriceItem),
    ...(priceRange ? { priceRange } : {}),
    faqs: parseList(raw['faqs'], parseFaq),
    policies: parseList(raw['policies'], parsePolicy),
    ...(targetAudience ? { targetAudience } : {}),
    advantages: parseList(raw['advantages'], parseString),
    ...(tone ? { tone } : {}),
    paymentMethods: parseList(raw['paymentMethods'], parseString),
    ...(instructions ? { instructions } : {}),
    leadFields: parseLeadFields(raw['leadFields']),
    ...(removed.length ? { removed } : {}),
  };
}
