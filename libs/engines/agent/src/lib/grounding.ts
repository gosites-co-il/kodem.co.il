import type { AgentTurnInput } from '@kodem/contracts';

/*
 * A price, an hour or a phone number in a reply must be one the business has.
 * This catches wrong digits, not wrong wording: a known price given for the
 * wrong service passes.
 */

const PHONE = /(?<!\d)(?:\+?972|0|1[- ]?[78]00)(?:[- ()]*\d){6,10}(?!\d)/g;
const TIME = /(?<!\d)([01]?\d|2[0-4]):([0-5]\d)(?!\d)/g;
const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
const AMOUNT = String.raw`\d[\d,]*(?:\.\d+)?`;
const CURRENCY = String.raw`(?:₪|\$|€|ש["״']{1,2}ח|שח(?![֐-׿])|שקל(?:ים)?|NIS|ILS)`;
const PRICE = new RegExp(
  `${CURRENCY}\\s*${AMOUNT}(?:\\s*[-–—]\\s*${AMOUNT})?|${AMOUNT}(?:\\s*[-–—]\\s*${AMOUNT})?\\s*${CURRENCY}`,
  'gi',
);

function clean(text: string): string {
  return text.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
}

function phoneKey(raw: string): string {
  return raw.replace(/\D/g, '').replace(/^972/, '0').replace(/^00/, '0');
}

function numbersIn(text: string): number[] {
  return (text.match(NUMBER) ?? []).map((n) => Number(n.replace(/,/g, '')));
}

function timesIn(text: string): string[] {
  return [...text.matchAll(TIME)].map((m) => `${Number(m[1])}:${m[2]}`);
}

interface KnownNumbers {
  phones: Set<string>;
  times: Set<string>;
  prices: Set<number>;
  all: Set<number>;
}

function knownNumbers({ business: b, knowledge: k }: AgentTurnInput): KnownNumbers {
  const hours = k.openingHours
    ? [k.openingHours.value.text, ...(k.openingHours.value.entries ?? []).flatMap((e) => [e.opens, e.closes])].join('\n')
    : '';
  // Free text can hold anything: "ביטול עד 24 שעות", "משלוח ב-30 ₪", "פתוח עד 20:00".
  const free = [
    b.name,
    b.industry ?? '',
    b.description ?? '',
    ...b.services,
    ...k.faqs.flatMap((f) => [f.value.question, f.value.answer]),
    ...k.policies.map((p) => p.value.text),
    ...k.advantages.map((a) => a.value),
    ...k.paymentMethods.map((p) => p.value),
    k.targetAudience?.value ?? '',
  ].join('\n');
  const prices = [
    ...k.pricing.flatMap(({ value: p }) => [p.item, p.note ?? '', `${p.priceFrom ?? ''}`, `${p.priceTo ?? ''}`]),
    k.priceRange?.value ?? '',
  ].join('\n');
  const contact = [...b.phones, ...b.emails, ...b.addresses, b.website ?? '', ...k.serviceAreas.map((a) => a.value)].join('\n');
  const everything = clean([hours, free, prices, contact].join('\n'));

  // "9–18" means 9:00 and 18:00.
  const wholeHours = numbersIn(clean(hours).replace(TIME, ' ')).filter((n) => Number.isInteger(n) && n <= 24);
  return {
    phones: new Set((everything.match(PHONE) ?? []).map(phoneKey)),
    times: new Set([...timesIn(everything), ...wholeHours.map((h) => `${h}:00`)]),
    prices: new Set(numbersIn(clean(`${prices}\n${free}`))),
    all: new Set(numbersIn(everything.replace(PHONE, ' '))),
  };
}

/**
 * The numbers in a reply that the business does not have. A phone the customer
 * wrote may be repeated. Any other number of theirs may be repeated only in a
 * reply that states no fact, and never as a time or a price.
 */
export function unknownNumbers(reply: string, input: AgentTurnInput, kind: 'answer' | 'social'): string[] {
  const known = knownNumbers(input);
  const customer = clean(
    [...input.history.filter((m) => m.role === 'customer').map((m) => m.text), input.message].join('\n'),
  );
  const customerPhones = new Set((customer.match(PHONE) ?? []).map(phoneKey));
  const customerNumbers = new Set(kind === 'social' ? numbersIn(customer) : []);
  const unknown: string[] = [];

  // Leading "1." of a list is not a fact.
  let rest = clean(reply).replace(/^\s*\d{1,2}[.)]\s+/gm, '');
  rest = rest.replace(PHONE, (match) => {
    const phone = phoneKey(match);
    if (!known.phones.has(phone) && !customerPhones.has(phone)) unknown.push(phone);
    return ' ';
  });
  rest = rest.replace(PRICE, (match) => {
    for (const n of numbersIn(match)) if (!known.prices.has(n)) unknown.push(String(n));
    return ' ';
  });
  for (const time of timesIn(rest)) if (!known.times.has(time)) unknown.push(time);
  for (const n of numbersIn(rest.replace(TIME, ' '))) {
    if (!known.all.has(n) && !customerNumbers.has(n)) unknown.push(String(n));
  }
  return unknown;
}
