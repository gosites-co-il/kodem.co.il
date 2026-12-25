import type { ModuleId } from './workspace-setup';
import type { PlanId, UsageMetric } from './subscription';

/**
 * One plan in the price list. The price list is shared by the API, the app
 * and the marketing site; DEFAULT_PRICING_PLANS is the built-in copy used
 * until (and whenever) the stored one is unavailable.
 *
 * Money is in agorot (1 ILS = 100) so prices never pass through floats.
 */
export interface PricingPlan {
  id: PlanId;
  name: string;
  tagline: string;
  badge: string | null;
  ctaLabel: string | null;
  /** Monthly price in agorot. */
  priceMonthly: number;
  /** One-time setup fee in agorot; 0 when there is none. */
  setupFee: number;
  currency: 'ILS';
  /** Whether the shown prices already include VAT. */
  vatIncluded: boolean;
  /** Feature lines shown on the plan card. */
  features: string[];
  modules: ModuleId[];
  /** Per-metric monthly limit; null means unlimited. */
  limits: Record<UsageMetric, number | null>;
  /** Shown on the marketing site and the in-app plan comparison. */
  public: boolean;
  /** Can be bought from inside the app (otherwise "talk to us"). */
  selfServe: boolean;
  /** Inactive plans cannot be chosen; existing subscribers keep them. */
  active: boolean;
  position: number;
  /** PayPal billing plan for the current price; set once billing is live. */
  paypalPlanId?: string | null;
}

/** What anonymous visitors may see of a plan. */
export type PublicPricingPlan = Pick<
  PricingPlan,
  | 'id'
  | 'name'
  | 'tagline'
  | 'badge'
  | 'ctaLabel'
  | 'priceMonthly'
  | 'setupFee'
  | 'currency'
  | 'vatIncluded'
  | 'features'
  | 'limits'
  | 'selfServe'
  | 'position'
>;

export const USAGE_METRICS: readonly UsageMetric[] = ['members', 'events', 'ai_requests', 'workspaces', 'site_pages'];

export const ALL_MODULE_IDS: readonly ModuleId[] = [
  'crm',
  'conversations',
  'knowledge',
  'insights',
  'digital_card',
  'campaign_manager',
  'automation',
  'external_ai',
];

/** Plans the system relies on: never deleted; beta is never public. */
export const FREE_PLAN_ID = 'free';
export const BETA_PLAN_ID = 'beta';
export const SYSTEM_PLAN_IDS: readonly PlanId[] = [FREE_PLAN_ID, BETA_PLAN_ID];

/** Old plan ids still stored on subscriptions, and the plan they mean now. */
export const LEGACY_PLAN_ALIASES: Readonly<Record<string, PlanId>> = { enterprise: 'pro' };

const FREE_MODULES: ModuleId[] = ['crm', 'conversations', 'knowledge', 'insights', 'digital_card'];
const STARTER_MODULES: ModuleId[] = [...FREE_MODULES, 'campaign_manager'];
const GROWTH_MODULES: ModuleId[] = [...STARTER_MODULES, 'automation'];
const UNLIMITED: Record<UsageMetric, number | null> = {
  members: null,
  events: null,
  ai_requests: null,
  workspaces: null,
  site_pages: null,
};

export const DEFAULT_PRICING_PLANS: readonly PricingPlan[] = [
  {
    id: FREE_PLAN_ID,
    name: 'Free',
    tagline: 'להכיר את KODEM בלי התחייבות.',
    badge: null,
    ctaLabel: 'מתחילים בחינם',
    priceMonthly: 0,
    setupFee: 0,
    currency: 'ILS',
    vatIncluded: false,
    features: ['סוכן AI בעברית', 'CRM ותיבת שיחות', 'עד 2 חברי צוות'],
    modules: FREE_MODULES,
    limits: { members: 2, events: 500, ai_requests: 100, workspaces: 1, site_pages: 30 },
    public: false,
    selfServe: true,
    active: true,
    position: 0,
  },
  {
    id: BETA_PLAN_ID,
    name: 'Beta',
    tagline: 'ללקוחות הבטא, חינם לתמיד.',
    badge: null,
    ctaLabel: null,
    priceMonthly: 0,
    setupFee: 0,
    currency: 'ILS',
    vatIncluded: false,
    features: ['כל המודולים', 'תודה שהייתם איתנו מההתחלה'],
    modules: [...ALL_MODULE_IDS],
    limits: { members: 15, events: 50000, ai_requests: 5000, workspaces: 3, site_pages: 500 },
    public: false,
    selfServe: false,
    active: true,
    position: 1,
  },
  {
    id: 'starter',
    name: 'Starter',
    tagline: 'לעסק שרוצה להפסיק לאבד לידים.',
    badge: null,
    ctaLabel: 'מתחילים עם Starter',
    priceMonthly: 39000,
    setupFee: 99000,
    currency: 'ILS',
    vatIncluded: false,
    features: [
      'בוט AI מלא בעברית',
      'לידים ללא הגבלה',
      'CRM ופולו-אפים אוטומטיים',
      'חיבור פייסבוק ואינסטגרם',
      'דף נחיתה וכרטיס ביקור דיגיטלי',
      'ניהול תורים',
    ],
    modules: STARTER_MODULES,
    limits: { members: 5, events: 5000, ai_requests: 1000, workspaces: 1, site_pages: 200 },
    public: true,
    selfServe: true,
    active: true,
    position: 2,
  },
  {
    id: 'growth',
    name: 'Growth',
    tagline: 'לעסק שרוצה לדעת בדיוק מה עובד.',
    badge: 'הכי משתלם',
    ctaLabel: 'מתחילים עם Growth',
    priceMonthly: 79000,
    setupFee: 99000,
    currency: 'ILS',
    vatIncluded: false,
    features: [
      'כל מה שב-Starter',
      'ניתוח משפך מכירות והמלצות AI',
      'דשבורד ROAS: פייסבוק וגוגל',
      'תובנות עסקיות שבועיות',
      '2 דפי נחיתה',
      'ייצור תכנים עם AI',
    ],
    modules: GROWTH_MODULES,
    limits: { members: 15, events: 50000, ai_requests: 10000, workspaces: 3, site_pages: 1000 },
    public: true,
    selfServe: true,
    active: true,
    position: 3,
  },
  {
    id: 'pro',
    name: 'Pro',
    tagline: 'לעסקים עם נפח גבוה ולסוכנויות.',
    badge: null,
    ctaLabel: 'מתחילים עם Pro',
    priceMonthly: 149000,
    setupFee: 99000,
    currency: 'ILS',
    vatIncluded: false,
    features: [
      'כל מה שב-Growth',
      'אימון מכירות AI לצוות',
      '5 דפי נחיתה ואתר תדמית',
      'White Label לסוכנויות',
      'אנליטיקס מלא לאתר',
    ],
    modules: [...ALL_MODULE_IDS],
    limits: UNLIMITED,
    public: true,
    selfServe: true,
    active: true,
    position: 4,
  },
];

/** The id a stored plan id means today (legacy aliases resolved, trimmed). */
export function normalizePlanId(planId: string | null | undefined): PlanId {
  const id = (planId ?? '').trim();
  if (!id) return FREE_PLAN_ID;
  return LEGACY_PLAN_ALIASES[id] ?? id;
}

/**
 * The plan a subscription is on. Unknown ids fall back to Free from the same
 * list, then to the built-in Free, so a workspace is never without limits.
 */
export function resolvePricingPlan(
  plans: readonly PricingPlan[],
  planId: string | null | undefined,
): PricingPlan {
  const id = normalizePlanId(planId);
  return (
    plans.find((p) => p.id === id) ??
    plans.find((p) => p.id === FREE_PLAN_ID) ??
    (DEFAULT_PRICING_PLANS.find((p) => p.id === FREE_PLAN_ID) as PricingPlan)
  );
}

/** Plans to show visitors, in order, without internal fields. */
export function publicPricingPlans(plans: readonly PricingPlan[]): PublicPricingPlan[] {
  return plans
    .filter((p) => p.active && p.public && p.id !== BETA_PLAN_ID)
    .sort((a, b) => a.position - b.position)
    .map((p) => ({
      id: p.id,
      name: p.name,
      tagline: p.tagline,
      badge: p.badge,
      ctaLabel: p.ctaLabel,
      priceMonthly: p.priceMonthly,
      setupFee: p.setupFee,
      currency: p.currency,
      vatIncluded: p.vatIncluded,
      features: [...p.features],
      limits: { ...p.limits },
      selfServe: p.selfServe,
      position: p.position,
    }));
}

/** Whole shekels for display, e.g. 39000 → 390. */
export function agorotToIls(agorot: number): number {
  return Math.round(agorot) / 100;
}

export type PricingPlanValidation =
  | { ok: true; plan: PricingPlan }
  | { ok: false; message: string };

const PLAN_ID_PATTERN = /^[a-z][a-z0-9_-]{1,31}$/;
const MAX_PRICE_AGOROT = 100_000_00;

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim().length <= max ? value.trim() : null;
}

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  const t = text(value, max);
  return t === null ? undefined : t;
}

function money(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_PRICE_AGOROT
    ? value
    : null;
}

/**
 * Check a plan coming from the admin editor. Returns a Hebrew message for the
 * first problem found. System plans keep their id and Beta stays private.
 */
export function validatePricingPlan(input: unknown): PricingPlanValidation {
  if (!input || typeof input !== 'object') return { ok: false, message: 'נתוני תוכנית חסרים' };
  const raw = input as Record<string, unknown>;

  const id = typeof raw['id'] === 'string' ? raw['id'].trim() : '';
  if (!PLAN_ID_PATTERN.test(id)) {
    return { ok: false, message: 'מזהה תוכנית: אותיות לטיניות קטנות, ספרות, מקף או קו תחתון (2–32 תווים)' };
  }
  if (LEGACY_PLAN_ALIASES[id]) return { ok: false, message: `המזהה ${id} שמור לתוכנית ישנה` };

  const name = text(raw['name'], 40);
  if (!name) return { ok: false, message: 'שם התוכנית חובה (עד 40 תווים)' };
  const tagline = text(raw['tagline'] ?? '', 160);
  if (tagline === null) return { ok: false, message: 'תיאור קצר: עד 160 תווים' };
  const badge = optionalText(raw['badge'], 30);
  if (badge === undefined) return { ok: false, message: 'תג: עד 30 תווים' };
  const ctaLabel = optionalText(raw['ctaLabel'], 40);
  if (ctaLabel === undefined) return { ok: false, message: 'טקסט הכפתור: עד 40 תווים' };

  const priceMonthly = money(raw['priceMonthly']);
  if (priceMonthly === null) return { ok: false, message: 'מחיר חודשי לא תקין' };
  const setupFee = money(raw['setupFee'] ?? 0);
  if (setupFee === null) return { ok: false, message: 'דמי הקמה לא תקינים' };
  if ((raw['currency'] ?? 'ILS') !== 'ILS') return { ok: false, message: 'כרגע נתמך רק שקל (ILS)' };

  const featuresRaw = raw['features'] ?? [];
  if (!Array.isArray(featuresRaw) || featuresRaw.length > 20) {
    return { ok: false, message: 'עד 20 שורות פיצ׳רים' };
  }
  const features: string[] = [];
  for (const f of featuresRaw) {
    const line = text(f, 120);
    if (line === null) return { ok: false, message: 'כל שורת פיצ׳ר: טקסט עד 120 תווים' };
    if (line) features.push(line);
  }

  const modulesRaw = raw['modules'] ?? [];
  if (!Array.isArray(modulesRaw)) return { ok: false, message: 'רשימת מודולים לא תקינה' };
  const modules: ModuleId[] = [];
  for (const m of modulesRaw) {
    if (!ALL_MODULE_IDS.includes(m as ModuleId)) return { ok: false, message: `מודול לא מוכר: ${String(m)}` };
    if (!modules.includes(m as ModuleId)) modules.push(m as ModuleId);
  }

  const limitsRaw = raw['limits'];
  if (!limitsRaw || typeof limitsRaw !== 'object') return { ok: false, message: 'מגבלות שימוש חסרות' };
  const limits = {} as Record<UsageMetric, number | null>;
  for (const metric of USAGE_METRICS) {
    const value = (limitsRaw as Record<string, unknown>)[metric];
    if (value === null || value === undefined) {
      limits[metric] = null;
    } else if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
      limits[metric] = value;
    } else {
      return { ok: false, message: `מגבלה לא תקינה: ${metric}` };
    }
  }

  const position = raw['position'] ?? 0;
  if (typeof position !== 'number' || !Number.isInteger(position) || position < 0) {
    return { ok: false, message: 'מיקום לא תקין' };
  }
  const paypalPlanId = optionalText(raw['paypalPlanId'], 64);
  if (paypalPlanId === undefined) return { ok: false, message: 'מזהה PayPal לא תקין' };

  const plan: PricingPlan = {
    id,
    name,
    tagline,
    badge,
    ctaLabel,
    priceMonthly,
    setupFee,
    currency: 'ILS',
    vatIncluded: raw['vatIncluded'] === true,
    features,
    modules,
    limits,
    public: raw['public'] === true,
    selfServe: raw['selfServe'] === true,
    active: raw['active'] !== false,
    position,
    paypalPlanId,
  };

  if (plan.id === BETA_PLAN_ID && plan.public) return { ok: false, message: 'תוכנית הבטא לא מוצגת באתר' };
  if (SYSTEM_PLAN_IDS.includes(plan.id) && !plan.active) {
    return { ok: false, message: 'אי אפשר להשבית תוכנית מערכת' };
  }
  return { ok: true, plan };
}

/** A plan's display name from the built-in list; the id itself when unknown. */
export function planDisplayName(planId: string | null | undefined): string {
  const id = normalizePlanId(planId);
  return DEFAULT_PRICING_PLANS.find((p) => p.id === id)?.name ?? id;
}

/** A plan as the admin price-list editor sees it. */
export interface AdminPricingPlan extends PricingPlan {
  /** Workspaces currently subscribed (legacy ids counted under their plan). */
  subscribers: number;
  /** Free and Beta: cannot be deactivated; Beta is never public. */
  system: boolean;
}
