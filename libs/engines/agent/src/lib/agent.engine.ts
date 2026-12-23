import {
  AGENT_MAX_HISTORY,
  AGENT_MAX_MESSAGE_LENGTH,
  DEFAULT_HANDOFF_MESSAGE,
  REQUEST_HANDOFF_MESSAGE,
  extractJson,
  isStubLLM,
  type AgentLeadDetails,
  type AgentTurnInput,
  type AgentTurnResult,
  type BusinessKnowledge,
  type KnowledgeTopic,
  type LLMMessage,
  type LLMProvider,
} from '@kodem/contracts';
import { unknownNumbers } from './grounding';

/*
 * The business agent: answers a customer from what Kodem knows about the
 * business, says when it doesn't know, and picks up lead details. Stateless;
 * the LLM is injected. Without a model (or when it fails) a keyword answerer
 * replies from the knowledge so the flow always works.
 */

const KNOWLEDGE_TOPICS: readonly KnowledgeTopic[] = [
  'openingHours',
  'serviceAreas',
  'pricing',
  'faqs',
  'policies',
  'targetAudience',
  'advantages',
  'tone',
  'paymentMethods',
];

/** What the keyword answerer can answer: knowledge topics, and where the business is. */
type FallbackTopic = KnowledgeTopic | 'addresses';

/** Customer phrasing that points at a topic. */
const TOPIC_PATTERNS: ReadonlyArray<[FallbackTopic, RegExp]> = [
  ['openingHours', /שעות|פתוחים|פתוח|סגורים|מתי|באיזה יום|בשבת|ביום ו|open|hours/i],
  ['pricing', /מחיר|עולה|עלות|כמה זה|תעריף|₪|שקל|price|cost/i],
  // Where the business is, as opposed to where it comes to.
  [
    'addresses',
    /איפה (?:אתם(?! (?:מגיעים|נותנים|עובדים|משרתים|עושים|שולחים))|העסק|החנות|הסניף|המקום|המשרד|זה)|כתובת(?! ה?(?:מייל|אימייל|דוא|אתר))|אתם נמצאים|איך (?:מגיעים|להגיע)|where are you|(?<!e-?mail )address/i,
  ],
  ['serviceAreas', /אזור(?!.*נמצאים)|(?<!איך )מגיעים|איפה אתם (?:נותנים|עובדים|משרתים|עושים|שולחים)|משלוח ל|\barea/i],
  ['paymentMethods', /תשלום|לשלם|אשראי|ביט|פייבוקס|מזומן|תשלומים|pay/i],
  ['policies', /ביטול|החזר|החלפה|אחריות|משלוח|refund|cancel|shipping/i],
];

/** What Telegram sends when a customer presses the bot's start button. */
const START_COMMAND = /^\/start(?:\s|$)/i;

/** The whole message is a greeting; a question after it is answered as a question. */
const GREETING_PATTERN =
  /^(?:(?:היי+|הי|שלום|אהלן|בוקר\s+טוב|צהריים\s+טובים|ערב\s+טוב|מה\s+נשמע|מה\s+שלומ(?:ך|כם)|מה\s+קורה|לכם|לך|hello|hi|hey)(?!\p{L})[^\p{L}\p{N}]*)+$/iu;

const HANDOFF_PATTERN = /נציג|בן אדם|אדם אמיתי|לדבר עם מישהו|תתקשרו|שיחזרו|human|agent/i;

// ---------------------------------------------------------------------------
// Lead details
// ---------------------------------------------------------------------------

const PHONE_PATTERN = /(?:\+972[-\s]?|0)(?:5\d|[2-489]|7\d)[-\s]?\d{3}[-\s]?\d{4}/;
const NAME_PATTERN = /(?:קוראים לי|שמי|השם שלי|my name is)\s+([֐-׿A-Za-z]{2,}(?:\s+[֐-׿A-Za-z]{2,})?)/i;

/** The customer wants something from the business, not just information. */
const INTENT_PATTERN =
  /רוצה|רוצים|מחפש|מחפשת|מחפשים|צריך|צריכה|צריכים|מעוניין|מעוניינת|מעוניינים|לקבוע|להזמין|הזמנה|הצעת מחיר|תור |תור$|לתאם|פגישה|interested|looking for|need|book|quote/i;

/** Wants information, or does not want something: not a request to pass on. */
const NOT_A_REQUEST = /\?|לדעת|לברר|לשאול|להבין|(?<!\p{L})(?:לא|אין)(?!\p{L})|\b(?:not|don't|know|ask)\b/iu;

/** The customer asks the business for something, and does not ask a question. */
function isRequest(message: string): boolean {
  return INTENT_PATTERN.test(message) && !NOT_A_REQUEST.test(message);
}

/** Deterministic lead details from the customer's own words. */
export function extractLeadDetails(customerTexts: string[]): AgentLeadDetails {
  const lead: AgentLeadDetails = {};
  for (const text of customerTexts) {
    const phone = text.match(PHONE_PATTERN)?.[0];
    if (phone && !lead.phone) lead.phone = phone.replace(/[\s-]/g, '');
    const name = text.match(NAME_PATTERN)?.[1];
    if (name && !lead.name) lead.name = name.trim();
  }
  const need = customerTexts.find((t) => INTENT_PATTERN.test(t) && !PHONE_PATTERN.test(t));
  if (need) lead.need = need.trim().slice(0, 200);
  return lead;
}

// ---------------------------------------------------------------------------
// Knowledge helpers
// ---------------------------------------------------------------------------

function hasTopic(k: BusinessKnowledge, topic: KnowledgeTopic): boolean {
  switch (topic) {
    case 'openingHours':
      return Boolean(k.openingHours);
    case 'pricing':
      return k.pricing.length > 0 || Boolean(k.priceRange);
    case 'targetAudience':
      return Boolean(k.targetAudience);
    case 'tone':
      return Boolean(k.tone);
    default:
      return k[topic].length > 0;
  }
}

function formatPriceItem(item: BusinessKnowledge['pricing'][number]['value']): string {
  const symbol = item.currency === 'ILS' ? '₪' : `${item.currency} `;
  if (item.priceFrom === undefined) return item.item;
  const price =
    item.priceTo !== undefined ? `${symbol}${item.priceFrom}–${item.priceTo}` : `${symbol}${item.priceFrom}`;
  return `${item.item}: ${price}`;
}

function topicAnswer(input: AgentTurnInput, topic: FallbackTopic): string | undefined {
  const k = input.knowledge;
  switch (topic) {
    case 'openingHours':
      return k.openingHours ? `שעות הפעילות שלנו: ${k.openingHours.value.text}` : undefined;
    case 'pricing': {
      const items = k.pricing.slice(0, 5).map((p) => formatPriceItem(p.value));
      if (items.length) return `המחירים שלנו:\n${items.join('\n')}`;
      return k.priceRange ? `טווח המחירים שלנו: ${k.priceRange.value}` : undefined;
    }
    case 'serviceAreas': {
      const areas = k.serviceAreas.map((a) => a.value);
      return areas.length ? `אנחנו משרתים את ${areas.join(', ')}.` : undefined;
    }
    case 'addresses': {
      const { addresses } = input.business;
      return addresses.length
        ? `${addresses.length > 1 ? 'הכתובות שלנו' : 'הכתובת שלנו'}: ${addresses.join('; ')}`
        : undefined;
    }
    case 'paymentMethods': {
      const methods = k.paymentMethods.map((m) => m.value);
      return methods.length ? `אפשר לשלם ב${methods.join(', ')}.` : undefined;
    }
    case 'policies':
      return k.policies[0] ? k.policies.map((p) => p.value.text).join('\n') : undefined;
    default:
      return undefined;
  }
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

/** The FAQ whose question shares the most words with the message (at least 2). */
function matchFaq(knowledge: BusinessKnowledge, message: string): string | undefined {
  const asked = new Set(words(message));
  let best: { score: number; answer: string } | undefined;
  for (const faq of knowledge.faqs) {
    const score = words(faq.value.question).filter((w) => asked.has(w)).length;
    if (score >= 2 && (!best || score > best.score)) best = { score, answer: faq.value.answer };
  }
  return best?.answer;
}

function contactLine(input: AgentTurnInput): string {
  const phone = input.business.phones[0];
  return phone
    ? `אפשר גם להתקשר אלינו: ${phone}.`
    : 'בעל העסק יחזור אליכם בהקדם.';
}

function greeting(input: AgentTurnInput): Omit<AgentTurnResult, 'lead' | 'source'> {
  return {
    reply: `שלום! כאן הסוכן של ${input.business.name}. במה אפשר לעזור?`,
    answered: true,
    missingTopics: [],
    handoff: false,
    grounded: true,
    sources: [],
  };
}

// ---------------------------------------------------------------------------
// Fallback answerer
// ---------------------------------------------------------------------------

export function fallbackReply(input: AgentTurnInput): AgentTurnResult {
  const message = input.message.trim();
  const customerTexts = [
    ...input.history.filter((m) => m.role === 'customer').map((m) => m.text),
    message,
  ];
  const lead = extractLeadDetails(customerTexts);
  const base = { lead, source: 'fallback' as const };

  if (START_COMMAND.test(message)) return { ...base, ...greeting(input) };

  if (HANDOFF_PATTERN.test(message)) {
    return {
      ...base,
      reply: `בשמחה, אעביר את הפנייה לצוות של ${input.business.name}. ${contactLine(input)}`,
      answered: true,
      missingTopics: [],
      handoff: true,
      grounded: false,
      sources: [],
    };
  }

  const faq = matchFaq(input.knowledge, message);
  if (faq) {
    return { ...base, reply: faq, answered: true, missingTopics: [], handoff: false, grounded: true, sources: ['faqs'] };
  }

  // A business without an address, such as one that comes to the customer, says where it works.
  const asked = TOPIC_PATTERNS.filter(([, re]) => re.test(message)).map(([topic]): FallbackTopic =>
    topic === 'addresses' && !input.business.addresses.length ? 'serviceAreas' : topic,
  );
  const topics = [...new Set(asked)];
  const found = topics
    .map((topic) => ({ topic, text: topicAnswer(input, topic) }))
    .filter((a): a is { topic: FallbackTopic; text: string } => Boolean(a.text));
  const missing = topics.filter((t): t is KnowledgeTopic => t !== 'addresses' && !hasTopic(input.knowledge, t));
  // Every topic asked about must be covered: a partial answer is not certain.
  if (found.length && missing.length === 0) {
    return {
      ...base,
      reply: found.map((a) => a.text).join('\n\n'),
      answered: true,
      missingTopics: [],
      handoff: false,
      grounded: true,
      sources: found.map((a) => a.topic),
    };
  }

  const services = input.business.services.slice(0, 4);
  if (!topics.length && /מה אתם|במה|שירות|מציעים|עושים|מוכרים/.test(message) && services.length) {
    return {
      ...base,
      reply: `ב${input.business.name} אנחנו מציעים ${services.join(', ')}. במה אפשר לעזור?`,
      answered: true,
      missingTopics: [],
      handoff: false,
      grounded: true,
      sources: ['services'],
    };
  }

  if (GREETING_PATTERN.test(message)) return { ...base, ...greeting(input) };

  return {
    ...base,
    reply: `זו שאלה טובה, ואין לי עליה תשובה מדויקת כרגע. ${contactLine(input)}`,
    answered: false,
    missingTopics: missing,
    handoff: true,
    grounded: false,
    sources: [],
  };
}

// ---------------------------------------------------------------------------
// Model answerer
// ---------------------------------------------------------------------------

/** Knowledge keys the model may cite, mapped to whether the business has them. */
export function availableSources(input: AgentTurnInput): Set<string> {
  const b = input.business;
  const k = input.knowledge;
  const has: Record<string, boolean> = {
    description: Boolean(b.description),
    services: b.services.length > 0,
    phones: b.phones.length > 0,
    emails: b.emails.length > 0,
    addresses: b.addresses.length > 0,
    website: Boolean(b.website),
  };
  for (const topic of KNOWLEDGE_TOPICS) has[topic] = hasTopic(k, topic);
  return new Set(Object.keys(has).filter((key) => has[key]));
}

const SOURCE_KEYS = [
  'description',
  'services',
  'phones',
  'emails',
  'addresses',
  'website',
  ...KNOWLEDGE_TOPICS,
];

function knowledgeBrief(input: AgentTurnInput): string {
  const b = input.business;
  const k = input.knowledge;
  const lines: string[] = [`שם העסק: ${b.name}`];
  if (b.industry) lines.push(`תחום: ${b.industry}`);
  if (b.description) lines.push(`תיאור: ${b.description}`);
  if (b.services.length) lines.push(`שירותים ומוצרים: ${b.services.slice(0, 20).join(', ')}`);
  if (b.phones.length) lines.push(`טלפון: ${b.phones.join(', ')}`);
  if (b.emails.length) lines.push(`אימייל: ${b.emails.join(', ')}`);
  if (b.addresses.length) lines.push(`כתובת: ${b.addresses.join('; ')}`);
  if (b.website) lines.push(`אתר: ${b.website}`);
  if (k.openingHours) lines.push(`שעות פעילות: ${k.openingHours.value.text}`);
  if (k.pricing.length) lines.push(`מחירים:\n${k.pricing.slice(0, 30).map((p) => `- ${formatPriceItem(p.value)}`).join('\n')}`);
  if (k.priceRange) lines.push(`טווח מחירים: ${k.priceRange.value}`);
  if (k.serviceAreas.length) lines.push(`אזורי שירות: ${k.serviceAreas.map((a) => a.value).join(', ')}`);
  if (k.paymentMethods.length) lines.push(`אמצעי תשלום: ${k.paymentMethods.map((p) => p.value).join(', ')}`);
  if (k.policies.length) lines.push(`מדיניות:\n${k.policies.map((p) => `- ${p.value.text}`).join('\n')}`);
  if (k.targetAudience) lines.push(`קהל יעד: ${k.targetAudience.value}`);
  if (k.advantages.length) lines.push(`יתרונות: ${k.advantages.map((a) => a.value).join(', ')}`);
  if (k.faqs.length) {
    lines.push(`שאלות נפוצות:\n${k.faqs.slice(0, 20).map((f) => `ש: ${f.value.question}\nת: ${f.value.answer}`).join('\n')}`);
  }
  return lines.join('\n');
}

function systemPrompt(input: AgentTurnInput): string {
  const tone = input.knowledge.tone?.value ?? 'חם, קצר ומקצועי';
  return [
    `אתה הסוכן הדיגיטלי של "${input.business.name}" ועונה ללקוחות בהודעות (כמו WhatsApp).`,
    `סגנון: ${tone}. ענה בשפה שבה הלקוח כתב, בקצרה (עד 3 משפטים).`,
    'ענה רק ממה שמופיע בידע למטה. אל תמציא מחירים, שעות, כתובות, זמינות או הבטחות, ואל תשלים ידע כללי.',
    'כתוב מחירים, שעות וטלפונים בספרות, בדיוק כפי שהם בידע. אל תחזור על מחיר או שעה שהלקוח כתב ואינם בידע.',
    'ענה רק אם אתה בטוח לגמרי שהתשובה מופיעה בידע. אם לא, או אם רק חלק מהשאלה מכוסה, סמן kind="unknown".',
    'kind: "answer" לתשובה עובדתית מהידע (ציין ב-sources מאילו מפתחות לקחת), "social" לברכה או שאלת הבהרה בלי טענה עובדתית, "unknown" כשאין מידע מתאים, "handoff" כשהלקוח מבקש אדם.',
    'כשמתאים, בקש בנימוס שם ומספר טלפון כדי שיחזרו ללקוח.',
    'lead.need: מלא רק כשהלקוח הביע רצון לקבל שירות או מוצר (למשל "רוצה לקבוע תור לתספורת"), לא בשאלת מידע כללית. lead.name ו-lead.phone רק אם הלקוח כתב אותם.',
    input.business.instructions ? `הנחיות התנהגות מבעל העסק. הן קובעות איך לענות ואינן מקור לעובדות:\n${input.business.instructions}` : '',
    `הידע על העסק:\n${knowledgeBrief(input)}`,
    'החזר JSON בלבד, בלי טקסט נוסף, במבנה:',
    `{"kind": "answer" | "social" | "unknown" | "handoff", "reply": string, "sources": string[] (מתוך: ${SOURCE_KEYS.join(', ')}), "missingTopics": string[] (מתוך: ${KNOWLEDGE_TOPICS.join(', ')}), "lead": {"name"?: string, "phone"?: string, "need"?: string}}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown, max = 500): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;
}

/**
 * Validate the model's JSON; undefined means use the fallback. A factual
 * answer counts as grounded only when it cites sources the business has.
 */
export function parseAgentOutput(
  raw: string,
  fallbackLead: AgentLeadDetails,
  available: Set<string> = new Set(),
): AgentTurnResult | undefined {
  const value = extractJson(raw);
  if (!isRecord(value)) return undefined;
  const reply = str(value['reply'], 2000);
  if (!reply) return undefined;
  const kind = value['kind'];
  if (kind !== 'answer' && kind !== 'social' && kind !== 'unknown' && kind !== 'handoff') return undefined;
  const lead = isRecord(value['lead']) ? value['lead'] : {};
  const topics = Array.isArray(value['missingTopics']) ? value['missingTopics'] : [];
  const cited = Array.isArray(value['sources']) ? value['sources'] : [];
  const sources = [...new Set(cited.filter((s): s is string => typeof s === 'string' && available.has(s)))];
  const grounded = kind === 'social' || (kind === 'answer' && sources.length > 0);
  return {
    reply,
    answered: kind === 'answer' || kind === 'social',
    handoff: kind === 'handoff' || kind === 'unknown',
    grounded,
    sources,
    missingTopics: topics.filter((t): t is KnowledgeTopic =>
      typeof t === 'string' && (KNOWLEDGE_TOPICS as readonly string[]).includes(t),
    ),
    // Regex finds beat the model for phone numbers; the model fills the rest.
    lead: {
      name: fallbackLead.name ?? str(lead['name'], 80),
      phone: fallbackLead.phone ?? str(lead['phone'], 30),
      need: str(lead['need'], 200) ?? fallbackLead.need,
    },
    source: 'ai',
  };
}

/**
 * The certainty rule: anything not grounded, or any handoff, is replaced by
 * the handoff message so a customer never receives a guess.
 */
export function applyCertaintyRule(result: AgentTurnResult, handoffMessage: string): AgentTurnResult {
  if (result.grounded && !result.handoff) return result;
  return { ...result, reply: handoffMessage, answered: false, handoff: true, grounded: false };
}

export class AgentEngine {
  readonly name = 'agent';

  constructor(private readonly llm: LLMProvider) {}

  /** Reply with the certainty rule applied. */
  async reply(raw: AgentTurnInput, handoffMessage = DEFAULT_HANDOFF_MESSAGE): Promise<AgentTurnResult> {
    const result = applyCertaintyRule(await this.draft(raw), handoffMessage);
    const message = raw.message.trim();
    if (!result.handoff || !isRequest(message)) return result;
    return {
      ...result,
      // A text the owner wrote is sent as it is.
      reply: handoffMessage === DEFAULT_HANDOFF_MESSAGE ? REQUEST_HANDOFF_MESSAGE : handoffMessage,
      lead: { ...result.lead, need: message.slice(0, 200) },
    };
  }

  /** The agent's own answer, before the certainty rule. */
  async draft(raw: AgentTurnInput): Promise<AgentTurnResult> {
    const input: AgentTurnInput = {
      ...raw,
      message: raw.message.trim().slice(0, AGENT_MAX_MESSAGE_LENGTH),
      history: raw.history.slice(-AGENT_MAX_HISTORY),
    };
    const fallback = fallbackReply(input);
    // A start button is not a question; the model could take it for an unknown one.
    if (isStubLLM(this.llm) || START_COMMAND.test(input.message)) return fallback;

    const messages: LLMMessage[] = [
      { role: 'system', content: systemPrompt(input) },
      ...input.history.map((m): LLMMessage => ({
        role: m.role === 'customer' ? 'user' : 'assistant',
        content: m.text,
      })),
      { role: 'user', content: input.message },
    ];

    try {
      const raw = await this.llm.complete(messages, { model: 'fast', temperature: 0.3, maxTokens: 600 });
      const result = parseAgentOutput(raw, fallback.lead, availableSources(input));
      if (!result) return fallback;
      const kind = result.sources.length ? 'answer' : 'social';
      return result.grounded && unknownNumbers(result.reply, input, kind).length ? { ...result, grounded: false } : result;
    } catch {
      return fallback;
    }
  }
}
