'use client';

import { useState, type ReactNode } from 'react';
import {
  agorotToIls,
  ALL_MODULE_IDS,
  BETA_PLAN_ID,
  USAGE_METRICS,
  type AdminPricingPlan,
  type ModuleId,
  type PricingPlan,
  type UsageMetric,
} from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@kodem/design-system/components/ui/dialog';
import { Input } from '@kodem/design-system/components/ui/input';
import { Label } from '@kodem/design-system/components/ui/label';
import { Textarea } from '@kodem/design-system/components/ui/textarea';
import { api, isApiError } from '../../../lib/api';
import { formatNumber } from '../format';
import { MODULE_LABELS } from '../labels';

const LIMIT_LABELS: Record<UsageMetric, string> = {
  members: 'חברי צוות',
  ai_requests: 'בקשות AI בחודש',
  workspaces: 'סביבות לבעלים',
  events: 'אירועי מערכת בחודש',
  site_pages: 'דפי אתר לסריקה בחודש',
};

type Form = {
  id: string;
  name: string;
  tagline: string;
  badge: string;
  ctaLabel: string;
  price: string;
  setupFee: string;
  vatIncluded: boolean;
  features: string;
  modules: ModuleId[];
  /** Empty means unlimited. */
  limits: Record<UsageMetric, string>;
  public: boolean;
  selfServe: boolean;
  active: boolean;
  position: string;
};

function toForm(plan: AdminPricingPlan | null, nextPosition: number): Form {
  const limit = (metric: UsageMetric) => String(plan ? (plan.limits[metric] ?? '') : 1);
  return {
    id: plan?.id ?? '',
    name: plan?.name ?? '',
    tagline: plan?.tagline ?? '',
    badge: plan?.badge ?? '',
    ctaLabel: plan?.ctaLabel ?? '',
    price: plan ? String(agorotToIls(plan.priceMonthly)) : '',
    setupFee: String(agorotToIls(plan?.setupFee ?? 0)),
    vatIncluded: plan?.vatIncluded ?? false,
    features: plan?.features.join('\n') ?? '',
    modules: plan?.modules ?? ['crm', 'conversations', 'knowledge', 'insights'],
    limits: {
      members: limit('members'),
      ai_requests: limit('ai_requests'),
      workspaces: limit('workspaces'),
      events: limit('events'),
      site_pages: limit('site_pages'),
    },
    // A new plan stays off the site until someone chooses to show it.
    public: plan?.public ?? false,
    selfServe: plan?.selfServe ?? false,
    active: plan?.active ?? true,
    position: String(plan?.position ?? nextPosition),
  };
}

const toAgorot = (ils: string) => Math.round(Number(ils) * 100);
const toLimit = (value: string) => (value.trim() === '' ? null : Number(value));

function toPlan(form: Form): PricingPlan {
  return {
    id: form.id,
    name: form.name,
    tagline: form.tagline,
    badge: form.badge || null,
    ctaLabel: form.ctaLabel || null,
    priceMonthly: toAgorot(form.price),
    setupFee: toAgorot(form.setupFee),
    currency: 'ILS',
    vatIncluded: form.vatIncluded,
    features: form.features.split('\n').filter((line) => line.trim()),
    modules: form.modules,
    limits: {
      members: toLimit(form.limits.members),
      ai_requests: toLimit(form.limits.ai_requests),
      workspaces: toLimit(form.limits.workspaces),
      events: toLimit(form.limits.events),
      site_pages: toLimit(form.limits.site_pages),
    },
    public: form.public,
    selfServe: form.selfServe,
    active: form.active,
    position: Number(form.position),
  };
}

/** Create or edit one plan of the price list. Plans are never deleted. */
export function PlanDialog({
  plan,
  nextPosition,
  onClose,
  onSaved,
}: {
  plan: AdminPricingPlan | null;
  nextPosition: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<Form>(() => toForm(plan, nextPosition));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (change: Partial<Form>) => setForm((current) => ({ ...current, ...change }));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (plan) await api.adminUpdatePricingPlan(plan.id, toPlan(form));
      else await api.adminCreatePricingPlan(toPlan(form));
      onSaved();
    } catch (err) {
      setError(isApiError(err) ? err.message : 'שמירת החבילה נכשלה');
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="text-start sm:text-start">
          <DialogTitle>{plan ? `עריכת ${plan.name}` : 'חבילה חדשה'}</DialogTitle>
          <DialogDescription>
            {plan && plan.subscribers > 0
              ? `סביבות מנויות: ${formatNumber(plan.subscribers)}. שינוי במכסות ובמודולים חל גם עליהן.`
              : 'אין עדיין סביבות מנויות לחבילה הזו.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="grid gap-6">
          <Group title="פרטים">
            <Text label="שם" required maxLength={40} value={form.name} onChange={(name) => set({ name })} />
            <Text
              label="מזהה באנגלית"
              dir="ltr"
              required
              maxLength={32}
              pattern="[a-z][a-z0-9_\-]{1,31}"
              title="אותיות קטנות באנגלית, ספרות, מקף או קו תחתון, 2 עד 32 תווים"
              disabled={plan !== null}
              value={form.id}
              onChange={(id) => set({ id })}
            />
            <Text
              label="תיאור קצר"
              wide
              maxLength={160}
              value={form.tagline}
              onChange={(tagline) => set({ tagline })}
            />
          </Group>

          <Group title="מחיר">
            <Text
              label="מחיר לחודש בש״ח"
              type="number"
              dir="ltr"
              required
              min="0"
              step="0.01"
              value={form.price}
              onChange={(price) => set({ price })}
            />
            <Text
              label="דמי הקמה בש״ח"
              type="number"
              dir="ltr"
              required
              min="0"
              step="0.01"
              value={form.setupFee}
              onChange={(setupFee) => set({ setupFee })}
            />
            <Check
              label="המחירים כוללים מע״מ"
              checked={form.vatIncluded}
              onChange={(vatIncluded) => set({ vatIncluded })}
            />
          </Group>

          <Group title="מכסות" hint="שדה ריק הוא ללא הגבלה.">
            {USAGE_METRICS.map((metric) => (
              <Text
                key={metric}
                label={LIMIT_LABELS[metric]}
                type="number"
                dir="ltr"
                min="0"
                step="1"
                placeholder="ללא הגבלה"
                value={form.limits[metric]}
                onChange={(value) => set({ limits: { ...form.limits, [metric]: value } })}
              />
            ))}
          </Group>

          <Group title="מודולים">
            {ALL_MODULE_IDS.map((id) => (
              <Check
                key={id}
                label={MODULE_LABELS[id]}
                checked={form.modules.includes(id)}
                onChange={(checked) =>
                  set({
                    modules: checked
                      ? [...form.modules, id]
                      : form.modules.filter((module) => module !== id),
                  })
                }
              />
            ))}
          </Group>

          <Group title="הצגה באתר">
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="plan-features">מה כלול, שורה לכל פריט</Label>
              <Textarea
                id="plan-features"
                rows={6}
                value={form.features}
                onChange={(event) => set({ features: event.target.value })}
              />
            </div>
            <Text
              label="תג מודגש"
              maxLength={30}
              placeholder="למשל: הכי משתלם"
              value={form.badge}
              onChange={(badge) => set({ badge })}
            />
            <Text
              label="טקסט הכפתור"
              maxLength={40}
              value={form.ctaLabel}
              onChange={(ctaLabel) => set({ ctaLabel })}
            />
            <Text
              label="סדר הצגה"
              type="number"
              dir="ltr"
              required
              min="0"
              step="1"
              value={form.position}
              onChange={(position) => set({ position })}
            />
            <Check
              label="חבילה פעילה"
              hint={plan?.system ? 'חבילת מערכת, אי אפשר להשבית אותה.' : 'חבילה לא פעילה נשארת ללקוחות שכבר מנויים.'}
              disabled={plan?.system}
              checked={form.active}
              onChange={(active) => set({ active })}
            />
            <Check
              label="מוצגת באתר"
              hint={form.id === BETA_PLAN_ID ? 'חבילת הבטא לא מוצגת באתר.' : undefined}
              disabled={form.id === BETA_PLAN_ID}
              checked={form.public}
              onChange={(isPublic) => set({ public: isPublic })}
            />
            <Check
              label="הרשמה עצמית"
              hint="בלי זה, הכפתור באתר מוביל ליצירת קשר."
              checked={form.selfServe}
              onChange={(selfServe) => set({ selfServe })}
            />
          </Group>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              ביטול
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'שומר…' : 'שמירה'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-3 text-sm font-semibold">
        {title}
        {hint ? <span className="ms-2 font-normal text-muted-foreground">{hint}</span> : null}
      </legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function Text({
  label,
  wide,
  onChange,
  ...input
}: { label: string; wide?: boolean; onChange: (value: string) => void } & Omit<
  React.ComponentProps<typeof Input>,
  'onChange' | 'id'
>) {
  const id = `plan-${label}`;
  return (
    <div className={wide ? 'grid gap-1.5 sm:col-span-2' : 'grid gap-1.5'}>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...input} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

function Check({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-1"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        {label}
        {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
      </span>
    </label>
  );
}
