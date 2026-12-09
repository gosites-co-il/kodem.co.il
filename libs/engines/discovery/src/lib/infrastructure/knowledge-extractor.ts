import type {
  FaqItem,
  OpeningHoursEntry,
  PolicyKind,
  PriceItem,
  Weekday,
} from '@kodem/contracts';
import { WEEKDAYS } from '@kodem/contracts';
import { extractVisibleText } from './html-extractor';

/*
 * Extraction of agent-facing business knowledge (hours, prices, FAQ, service
 * areas, payment, policies) from schema.org JSON-LD and from page HTML.
 * Pure functions: input HTML / JSON, output plain values. No fetching.
 */

// ---------------------------------------------------------------------------
// Opening hours
// ---------------------------------------------------------------------------

const DAY_ALIASES: Record<string, Weekday> = {
  su: 'sun', sun: 'sun', sunday: 'sun',
  mo: 'mon', mon: 'mon', monday: 'mon',
  tu: 'tue', tue: 'tue', tuesday: 'tue',
  we: 'wed', wed: 'wed', wednesday: 'wed',
  th: 'thu', thu: 'thu', thursday: 'thu',
  fr: 'fri', fri: 'fri', friday: 'fri',
  sa: 'sat', sat: 'sat', saturday: 'sat',
};

function toWeekday(raw: unknown): Weekday | undefined {
  if (typeof raw !== 'string') return undefined;
  // "https://schema.org/Monday", "http://schema.org/Monday", "Monday", "Mo"
  const name = raw.trim().replace(/^https?:\/\/schema\.org\//i, '').toLowerCase();
  return DAY_ALIASES[name];
}

/** "9:00" / "09:00:00" / "0900" -> "09:00"; undefined if not a time. */
export function normalizeTime(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const match = raw.trim().match(/^(\d{1,2}):?(\d{2})(?::\d{2})?$/);
  if (!match) return undefined;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 24 || minutes > 59) return undefined;
  const h = hours === 24 ? 23 : hours;
  const m = hours === 24 ? 59 : minutes;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function dayRange(from: Weekday, to: Weekday): Weekday[] {
  const start = WEEKDAYS.indexOf(from);
  const end = WEEKDAYS.indexOf(to);
  const days: Weekday[] = [];
  for (let i = start; ; i = (i + 1) % 7) {
    days.push(WEEKDAYS[i]);
    if (i === end || days.length === 7) break;
  }
  return days;
}

/** schema.org openingHoursSpecification: one object or an array, dayOfWeek a string or an array. */
export function parseOpeningHoursSpecification(value: unknown): OpeningHoursEntry[] {
  const specs = Array.isArray(value) ? value : [value];
  const entries: OpeningHoursEntry[] = [];
  for (const spec of specs) {
    if (!spec || typeof spec !== 'object') continue;
    const record = spec as Record<string, unknown>;
    const rawDays = Array.isArray(record['dayOfWeek'])
      ? record['dayOfWeek']
      : [record['dayOfWeek']];
    const days = rawDays.map(toWeekday).filter((d): d is Weekday => !!d);
    const opens = normalizeTime(record['opens']);
    const closes = normalizeTime(record['closes']);
    if (days.length && opens && closes) entries.push({ days, opens, closes });
  }
  return mergeEntries(entries);
}

/** schema.org openingHours text form: "Mo-Fr 09:00-18:00", "Su,Tu 10:00-14:00", or an array of those. */
export function parseOpeningHoursText(value: unknown): OpeningHoursEntry[] {
  const lines = Array.isArray(value) ? value : [value];
  const entries: OpeningHoursEntry[] = [];
  for (const line of lines) {
    if (typeof line !== 'string') continue;
    for (const part of line.split(/[;\n]/)) {
      const match = part
        .trim()
        .match(/^([A-Za-z,\- ]+?)\s+(\d{1,2}:?\d{2})\s*[-–]\s*(\d{1,2}:?\d{2})$/);
      if (!match) continue;
      const days = new Set<Weekday>();
      for (const token of match[1].split(',')) {
        const [from, to] = token.split('-').map((t) => toWeekday(t));
        if (from && to) dayRange(from, to).forEach((d) => days.add(d));
        else if (from) days.add(from);
      }
      const opens = normalizeTime(match[2]);
      const closes = normalizeTime(match[3]);
      if (days.size && opens && closes) {
        entries.push({ days: WEEKDAYS.filter((d) => days.has(d)), opens, closes });
      }
    }
  }
  return mergeEntries(entries);
}

/** Group days that share the same hours, so Sun..Thu 9-18 is one entry. */
function mergeEntries(entries: OpeningHoursEntry[]): OpeningHoursEntry[] {
  const byHours = new Map<string, Set<Weekday>>();
  for (const entry of entries) {
    const key = `${entry.opens}-${entry.closes}`;
    const days = byHours.get(key) ?? new Set<Weekday>();
    entry.days.forEach((d) => days.add(d));
    byHours.set(key, days);
  }
  return [...byHours.entries()]
    .map(([key, days]) => {
      const [opens, closes] = key.split('-');
      return { days: WEEKDAYS.filter((d) => days.has(d)), opens, closes };
    })
    .sort((a, b) => WEEKDAYS.indexOf(a.days[0]) - WEEKDAYS.indexOf(b.days[0]));
}

const HEBREW_DAY: Record<Weekday, string> = {
  sun: 'א׳', mon: 'ב׳', tue: 'ג׳', wed: 'ד׳', thu: 'ה׳', fri: 'ו׳', sat: 'שבת',
};

function formatDays(days: Weekday[]): string {
  // Collapse consecutive days into ranges: sun,mon,tue -> א׳–ג׳
  const indexes = days.map((d) => WEEKDAYS.indexOf(d)).sort((a, b) => a - b);
  const runs: number[][] = [];
  for (const i of indexes) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1] === i - 1) run.push(i);
    else runs.push([i]);
  }
  return runs
    .map((run) => {
      const first = HEBREW_DAY[WEEKDAYS[run[0]]];
      if (run.length === 1) return first;
      return `${first}–${HEBREW_DAY[WEEKDAYS[run[run.length - 1]]]}`;
    })
    .join(', ');
}

/** Customer-facing Hebrew text, e.g. "א׳–ה׳ 09:00–18:00 · ו׳ 09:00–13:00". */
export function formatOpeningHoursHe(entries: OpeningHoursEntry[]): string {
  return entries
    .map((e) => `${formatDays(e.days)} ${e.opens}–${e.closes}`)
    .join(' · ');
}

// ---------------------------------------------------------------------------
// schema.org: FAQ, offers, areas, payment
// ---------------------------------------------------------------------------

function str(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = extractVisibleText(value).trim();
  return text ? text : undefined;
}

function num(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/[,\s₪]/g, ''));
    return Number.isFinite(parsed) && value.trim() ? parsed : undefined;
  }
  return undefined;
}

function asArray(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function types(node: Record<string, unknown>): string[] {
  return asArray(node['@type']).map((t) => String(t).toLowerCase());
}

/** FAQPage → mainEntity[Question{name, acceptedAnswer{text}}]. */
export function readFaqPage(node: Record<string, unknown>): FaqItem[] {
  if (!types(node).includes('faqpage')) return [];
  return asArray(node['mainEntity']).flatMap((q): FaqItem[] => {
    const question = record(q);
    if (!question) return [];
    const answer = record(asArray(question['acceptedAnswer'])[0]);
    const questionText = str(question['name']);
    const answerText = str(answer?.['text']);
    return questionText && answerText
      ? [{ question: questionText, answer: answerText.slice(0, 600) }]
      : [];
  });
}

function offerToPrice(offer: Record<string, unknown>, fallbackName?: string): PriceItem | undefined {
  const itemOffered = record(offer['itemOffered']);
  const item = str(offer['name']) ?? str(itemOffered?.['name']) ?? fallbackName;
  if (!item) return undefined;
  const spec = record(asArray(offer['priceSpecification'])[0]);
  const price = num(offer['price']) ?? num(spec?.['price']);
  const low = num(offer['lowPrice']) ?? num(spec?.['minPrice']);
  const high = num(offer['highPrice']) ?? num(spec?.['maxPrice']);
  const priceFrom = price ?? low;
  if (priceFrom === undefined && high === undefined) return undefined;
  const currency =
    str(offer['priceCurrency']) ?? str(spec?.['priceCurrency']) ?? 'ILS';
  return {
    item,
    ...(priceFrom !== undefined ? { priceFrom } : {}),
    ...(high !== undefined && high !== priceFrom ? { priceTo: high } : {}),
    currency,
  };
}

/** offers / makesOffer / hasOfferCatalog (nested catalogs too), and Product/Service nodes with offers. */
export function readOffers(node: Record<string, unknown>, depth = 0): PriceItem[] {
  if (depth > 3) return [];
  const prices: PriceItem[] = [];
  const nodeName = str(node['name']);
  const isItem = types(node).some((t) => t === 'product' || t === 'service');

  for (const raw of [...asArray(node['offers']), ...asArray(node['makesOffer'])]) {
    const offer = record(raw);
    if (!offer) continue;
    const price = offerToPrice(offer, isItem ? nodeName : undefined);
    if (price) prices.push(price);
  }

  for (const raw of asArray(node['hasOfferCatalog'])) {
    const catalog = record(raw);
    if (!catalog) continue;
    for (const element of asArray(catalog['itemListElement'])) {
      const child = record(element);
      if (!child) continue;
      const direct = offerToPrice(child);
      if (direct) prices.push(direct);
      else if (types(child).includes('offercatalog')) {
        prices.push(...readOffers({ hasOfferCatalog: child }, depth + 1));
      } else {
        prices.push(...readOffers(child, depth + 1));
      }
    }
  }
  return prices;
}

/** areaServed: "Tel Aviv" | ["Tel Aviv", ...] | {name} | [{name}, {@type: City, name}]. */
export function readAreaServed(value: unknown): string[] {
  return asArray(value)
    .map((area) => (typeof area === 'string' ? str(area) : str(record(area)?.['name'])))
    .filter((a): a is string => !!a);
}

/** paymentAccepted: "Cash, Credit Card" or an array. */
export function readPaymentAccepted(value: unknown): string[] {
  return asArray(value)
    .flatMap((v) => (typeof v === 'string' ? v.split(/[,،;]/) : []))
    .map((v) => v.trim())
    .filter((v) => v.length >= 2);
}

// ---------------------------------------------------------------------------
// HTML: FAQ and prices on regular pages
// ---------------------------------------------------------------------------

/** <details><summary>Q</summary>A</details> and <dt>Q</dt><dd>A</dd> pairs. */
export function extractFaqFromHtml(html: string): FaqItem[] {
  const faqs: FaqItem[] = [];
  const details = /<details[^>]*>\s*<summary[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/gi;
  const definitions = /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi;
  for (const pattern of [details, definitions]) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(html)) !== null) {
      const question = extractVisibleText(match[1]);
      const answer = extractVisibleText(match[2]);
      if (question.length >= 5 && question.length <= 200 && answer.length >= 2) {
        faqs.push({ question, answer: answer.slice(0, 600) });
      }
    }
  }
  return faqs.slice(0, 30);
}

// "120 ₪", "₪120", "120 ש"ח", "120-180 ₪", "החל מ-90 ש״ח", "NIS 120"
const PRICE_PATTERN =
  /(?:₪|ש["״']?ח|nis|ils)\s*(\d[\d,]*(?:\.\d+)?)(?:\s*[-–]\s*(\d[\d,]*(?:\.\d+)?))?|(\d[\d,]*(?:\.\d+)?)(?:\s*[-–]\s*(\d[\d,]*(?:\.\d+)?))?\s*(?:₪|ש["״']?ח|nis|ils)/i;

/**
 * Price lines from list items, table rows and short paragraphs: the text
 * without the price becomes the item name. Only lines that look like
 * "<name> <price>" are kept, so prose that mentions money is skipped.
 */
export function extractPricesFromHtml(html: string): PriceItem[] {
  const blocks: string[] = [];
  const blockPattern = /<(li|tr|p|h[3-5])[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = blockPattern.exec(html)) !== null) {
    blocks.push(extractVisibleText(match[2]));
  }

  const prices: PriceItem[] = [];
  const seen = new Set<string>();
  for (const block of blocks) {
    if (block.length < 4 || block.length > 140) continue;
    const price = block.match(PRICE_PATTERN);
    if (!price) continue;
    const rawFrom = price[1] ?? price[3];
    // A leading zero or a huge amount is a phone or ID number next to a ₪ sign.
    if (/^0\d/.test(rawFrom)) continue;
    const from = num(rawFrom);
    const to = num(price[2] ?? price[4]);
    if (from === undefined || from > 1_000_000 || (to !== undefined && to > 1_000_000)) continue;
    const item = block
      .replace(price[0], ' ')
      .replace(/(?:החל\s*מ-?|מחיר:?|starting at|from)\s*$/i, '')
      .replace(/[\s:|\-–.]+$/, '')
      .replace(/^[\s:|\-–.]+/, '')
      .trim();
    if (from === undefined || item.length < 2 || item.length > 80 || /\d{5,}/.test(item)) {
      continue;
    }
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    prices.push({
      item,
      priceFrom: from,
      ...(to !== undefined && to !== from ? { priceTo: to } : {}),
      currency: 'ILS',
    });
  }
  return prices.slice(0, 40);
}

// ---------------------------------------------------------------------------
// Page classification
// ---------------------------------------------------------------------------

/** Path of a URL, percent-decoded and lowercased, so Hebrew slugs can be matched. */
export function decodedPath(url: string): string {
  try {
    const parsed = new URL(url);
    const path = `${parsed.pathname}${parsed.search}`;
    try {
      return decodeURIComponent(path).toLowerCase();
    } catch {
      return path.toLowerCase();
    }
  } catch {
    return '';
  }
}

const POLICY_HINTS: Array<{ kind: PolicyKind; hints: string[] }> = [
  { kind: 'shipping', hints: ['shipping', 'delivery', 'משלוח', 'משלוחים'] },
  { kind: 'returns', hints: ['return', 'refund', 'החזר', 'החזרות', 'החלפות'] },
  { kind: 'cancellation', hints: ['cancel', 'ביטול', 'ביטולים'] },
  { kind: 'warranty', hints: ['warranty', 'אחריות'] },
  { kind: 'payment', hints: ['payment', 'תשלום', 'תשלומים'] },
  { kind: 'other', hints: ['terms', 'policy', 'תקנון', 'מדיניות'] },
];

export function policyKindForPath(path: string): PolicyKind | undefined {
  return POLICY_HINTS.find((p) => p.hints.some((h) => path.includes(h)))?.kind;
}

export function isFaqPath(path: string): boolean {
  return ['faq', 'questions', 'שאלות', 'שאלות-נפוצות'].some((h) => path.includes(h));
}

export function isPricingPath(path: string): boolean {
  return ['pricing', 'price', 'prices', 'מחירון', 'מחירים'].some((h) => path.includes(h));
}

/**
 * Visible text of the page's main content: <main> or <article> when present,
 * otherwise the page without header, nav, footer and aside, so policy text
 * does not start with the site menu.
 */
export function extractMainText(html: string): string {
  const main =
    html.match(/<main[^>]*>([\s\S]*?)<\/main>/i)?.[1] ??
    html.match(/<article[^>]*>([\s\S]*?)<\/article>/i)?.[1];
  const content =
    main ??
    html
      .replace(/<header[\s\S]*?<\/header>/gi, ' ')
      .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
      .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
      .replace(/<aside[\s\S]*?<\/aside>/gi, ' ');
  return extractVisibleText(content);
}
