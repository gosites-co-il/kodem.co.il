/*
 * After a handoff the agent collects the details a person needs to get back
 * to the customer. Plain rules, no model: the agent asked a specific question,
 * so the answer is short, and a wrong guess would end up in the CRM.
 */

export type CustomerDetail = 'name' | 'phone' | 'email';

export interface CustomerDetails {
  name?: string;
  phone?: string;
  email?: string;
}

/** An Israeli number, or an international one that starts with +. */
const PHONE = /(?<!\d)(?:\+972[-\s]?|0)(?:5\d|[2-489]|7\d)[-\s]?\d{3}[-\s]?\d{4}(?!\d)|\+\d(?:[-\s]?\d){7,14}/;

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/** Words around the details, such as "קוראים לי" and "הטלפון שלי". */
const LABELS =
  /(?<!\p{L})(?:קוראים לי|השם שלי(?: הוא)?|שמי|השם|שם|זה|מדבר|מדברת|ו?ה?(?:טלפון|נייד|מספר)(?: שלי)?(?: הוא)?|ו?ה?(?:אימייל|מייל)(?: שלי)?(?: הוא)?|my name is|name|phone|e-?mail)(?!\p{L})/giu;

/** Short replies that are not a name. */
const NOT_A_NAME = new Set(
  (
    'תודה רבה כן לא אוקיי אוקי אוקיי ok okay yes no thanks thank you סבבה בסדר טוב מעולה מצוין נהדר יופי נכון אחלה ' +
    'שלום היי הי אהלן בוקר ערב צהריים לילה שבת hello hi hey ' +
    'אני אתה את אתם אנחנו הוא היא לי לך לכם אליי שלי של עם על אל גם רק עוד כבר ' +
    'מתי כמה איפה מה מי איך למה האם אפשר יש אין רוצה רוצים צריך צריכה צריכים מחפש מחפשת מעוניין מעוניינת ' +
    'נציג בעל העסק תחזרו תתקשרו תענו מחכה ממהר ממהרת דחוף חשוב מחר היום אחר עכשיו בבקשה סליחה טעות עזבו עולה'
  ).split(' '),
);

function readName(text: string): string | undefined {
  if (text.includes('?')) return undefined;
  const words = text
    .replace(PHONE, ' ')
    .replace(LABELS, ' ')
    .split(/[\s,.;:!\-–|/]+/)
    .filter(Boolean);
  if (!words.length || words.length > 3) return undefined;
  const isName = words.every((w) => /^[\p{L}'"׳״]{2,20}$/u.test(w) && !NOT_A_NAME.has(w.toLowerCase()));
  return isName ? words.join(' ') : undefined;
}

/** The details asked for that the customer's messages contain. */
export function readCustomerDetails(texts: string[], asked: readonly CustomerDetail[]): CustomerDetails {
  const details: CustomerDetails = {};
  for (const raw of texts) {
    const email = asked.includes('email') ? raw.match(EMAIL)?.[0] : undefined;
    if (email && !details.email) details.email = email.toLowerCase();
    const text = raw.replace(EMAIL, ' ');
    const phone = asked.includes('phone') ? text.match(PHONE)?.[0] : undefined;
    if (phone && !details.phone) details.phone = phone.replace(/[\s-]/g, '');
    const name = asked.includes('name') ? readName(text) : undefined;
    if (name && !details.name) details.name = name;
  }
  return details;
}

const DETAIL_NAMES: Record<CustomerDetail, string> = { name: 'שם מלא', phone: 'מספר טלפון', email: 'אימייל' };

const DETAIL_WORDS: Record<CustomerDetail, RegExp> = {
  name: /(?<!\p{L})ה?שם(?!\p{L})|name/iu,
  phone: /טלפון|נייד|phone/i,
  email: /מייל|דוא["״]ל|mail/i,
};

function list(details: readonly CustomerDetail[]): string {
  const names = details.map((detail) => DETAIL_NAMES[detail]);
  const last = names.pop() ?? '';
  return names.length ? `${names.join(', ')} ו${last}` : last;
}

/** Added to the handoff message. */
export function askForDetails(missing: readonly CustomerDetail[]): string {
  return `כדי שנוכל לחזור אליכם, כתבו לנו בבקשה ${list(missing)}.`;
}

/** The details that a handoff text the owner wrote does not already ask for. */
export function notAskedIn(text: string, missing: readonly CustomerDetail[]): CustomerDetail[] {
  return missing.filter((detail) => !DETAIL_WORDS[detail].test(text));
}

/** The answer once the customer gave details. */
export function detailsReply(name: string | undefined, missing: readonly CustomerDetail[]): string {
  const thanks = name ? `תודה ${name.split(' ')[0]}` : 'תודה';
  return missing.length ? `${thanks}. אפשר גם ${list(missing)}?` : `${thanks}, הפרטים נרשמו. נציג יחזור אליכם בהקדם.`;
}
