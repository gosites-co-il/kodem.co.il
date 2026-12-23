'use client';

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { Check, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import type {
  BusinessKnowledge,
  FaqItem,
  KnowledgeTopic,
  KnowledgeValue,
  PolicyItem,
  PolicyKind,
  PriceItem,
} from '@kodem/contracts';
import {
  ANSWERABLE_TOPICS,
  answerGap,
  approvedKnowledge,
  confirmKnowledge,
  confirmValue,
  formatPrice,
  knowledgeCoverage,
  knowledgeGaps,
  ownerValue,
  parsePriceText,
  pendingKnowledge,
} from '@kodem/workspace/bkm';
import { Input } from '@kodem/design-system/components/ui/input';
import { Textarea } from '@kodem/design-system/components/ui/textarea';
import { Progress } from '@kodem/design-system/components/ui/progress';
import { cn } from '@kodem/design-system/lib/utils';

// ---------------------------------------------------------------------------
// Copy
// ---------------------------------------------------------------------------

const SOURCE_LABEL: Record<KnowledgeValue<unknown>['source'], string> = {
  user: 'אישרת',
  google_business: 'Google Business',
  schema_org: 'מהאתר',
  website: 'מהאתר',
  facebook: 'Facebook',
  instagram: 'Instagram',
  ai: 'הערכת AI',
};

const POLICY_LABEL: Record<PolicyKind, string> = {
  shipping: 'משלוחים',
  returns: 'החזרות',
  cancellation: 'ביטולים',
  warranty: 'אחריות',
  payment: 'תשלום',
  booking: 'הזמנות',
  other: 'מדיניות',
};

const GAP_QUESTIONS: Partial<Record<KnowledgeTopic, { question: string; placeholder: string }>> = {
  openingHours: { question: 'מה שעות הפעילות?', placeholder: 'א׳–ה׳ 09:00–18:00, ו׳ 09:00–13:00' },
  pricing: { question: 'בערך כמה עולים השירותים?', placeholder: '150–300 ₪ לטיפול' },
  serviceAreas: { question: 'לאילו אזורים אתם מגיעים או משרתים?', placeholder: 'תל אביב, רמת גן, גבעתיים' },
  paymentMethods: { question: 'איך אפשר לשלם?', placeholder: 'אשראי, ביט, מזומן' },
  policies: { question: 'יש מדיניות ביטולים, החזרות או משלוחים שלקוחות שואלים עליה?', placeholder: 'ביטול עד 24 שעות לפני ללא חיוב' },
  targetAudience: { question: 'מי הלקוחות שלכם?', placeholder: 'משפחות צעירות באזור המרכז' },
  advantages: { question: 'מה מייחד אתכם מהמתחרים?', placeholder: 'יחס אישי, זמינות בערבים' },
  tone: { question: 'איך הסוכן צריך לדבר עם לקוחות?', placeholder: 'חם ואישי, בגוף ראשון רבים' },
};

const MAX_GAP_QUESTIONS = 4;

/**
 * review: onboarding, with a few questions about what is missing.
 * edit: the profile page, where the owner can also add to every list.
 * view: for members who may not edit.
 */
type KnowledgeMode = 'review' | 'edit' | 'view';
const ModeContext = createContext<KnowledgeMode>('review');

function ApproveAllButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="rounded-md px-2 py-1 text-xs font-semibold text-primary transition-colors hover:bg-muted disabled:opacity-50"
    >
      אישור הכול
    </button>
  );
}

// ---------------------------------------------------------------------------
// Item row: value + source + confirm / edit / remove
// ---------------------------------------------------------------------------

type EditField = { key: string; label: string; value: string; multiline?: boolean; dir?: 'ltr' };

function ItemRow({
  meta,
  children,
  fields,
  onSave,
  onConfirm,
  onRemove,
  disabled,
}: {
  meta: KnowledgeValue<unknown>;
  children: ReactNode;
  fields: EditField[];
  onSave: (values: Record<string, string>) => void;
  onConfirm: () => void;
  onRemove?: () => void;
  disabled?: boolean;
}) {
  const mode = useContext(ModeContext);
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});

  function startEdit() {
    setValues(Object.fromEntries(fields.map((f) => [f.key, f.value])));
    setEditing(true);
  }

  if (editing) {
    return (
      <li className="space-y-2 rounded-lg border bg-muted/30 p-2.5">
        {fields.map((field) => {
          const common = {
            value: values[field.key] ?? '',
            'aria-label': field.label,
            placeholder: field.label,
            dir: field.dir,
            onChange: (e: { target: { value: string } }) =>
              setValues((v) => ({ ...v, [field.key]: e.target.value })),
          };
          return field.multiline ? (
            <Textarea key={field.key} rows={3} className="text-sm" {...common} />
          ) : (
            <Input key={field.key} className="h-9 text-sm" {...common} />
          );
        })}
        <div className="flex gap-1.5">
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground"
            onClick={() => {
              onSave(values);
              setEditing(false);
            }}
          >
            <Check className="size-3.5" aria-hidden />
            שמירה
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted"
            onClick={() => setEditing(false)}
          >
            <X className="size-3.5" aria-hidden />
            ביטול
          </button>
        </div>
      </li>
    );
  }

  return (
    <li className="group flex items-start gap-2 rounded-lg px-1 py-1.5">
      <div className="min-w-0 flex-1 text-sm leading-relaxed">{children}</div>
      <span
        className={cn(
          'mt-0.5 shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium',
          meta.verified
            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
            : meta.source === 'ai'
              ? 'border-amber-200 bg-amber-50 text-amber-800'
              : 'border-border text-muted-foreground',
        )}
      >
        {meta.verified ? 'אישרת' : SOURCE_LABEL[meta.source]}
      </span>
      {mode === 'view' ? null : (
        <div className="flex shrink-0 items-center gap-0.5">
          {!meta.verified ? (
            <IconButton label="אישור" onClick={onConfirm} disabled={disabled}>
              <Check className="size-3.5" />
            </IconButton>
          ) : null}
          <IconButton label="עריכה" onClick={startEdit} disabled={disabled}>
            <Pencil className="size-3.5" />
          </IconButton>
          {onRemove ? (
            <IconButton label="הסרה" onClick={onRemove} disabled={disabled}>
              <Trash2 className="size-3.5" />
            </IconButton>
          ) : null}
        </div>
      )}
    </li>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
    >
      {children}
    </button>
  );
}

/** "Add" button that opens a small form. All fields are required unless marked optional. */
function AddItem({
  label,
  fields,
  disabled,
  onAdd,
}: {
  label: string;
  fields: { key: string; label: string; multiline?: boolean; optional?: boolean }[];
  disabled?: boolean;
  onAdd: (values: Record<string, string>) => void;
}) {
  const [values, setValues] = useState<Record<string, string> | null>(null);

  if (!values) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setValues({})}
        className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
      >
        <Plus className="size-3.5" aria-hidden />
        {label}
      </button>
    );
  }

  const ready = fields.every((f) => f.optional || values[f.key]?.trim());
  return (
    <form
      className="w-full space-y-2 rounded-lg border bg-muted/30 p-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        onAdd(Object.fromEntries(fields.map((f) => [f.key, values[f.key]?.trim() ?? ''])));
        setValues(null);
      }}
    >
      {fields.map((field, i) => {
        const common = {
          value: values[field.key] ?? '',
          'aria-label': field.label,
          placeholder: field.label,
          autoFocus: i === 0,
          onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [field.key]: e.target.value })),
        };
        return field.multiline ? (
          <Textarea key={field.key} rows={3} className="text-sm" {...common} />
        ) : (
          <Input key={field.key} className="h-9 text-sm" {...common} />
        );
      })}
      <div className="flex gap-1.5">
        <button
          type="submit"
          disabled={disabled || !ready}
          className="rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground disabled:opacity-50"
        >
          הוספה
        </button>
        <button
          type="button"
          className="rounded-md px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted"
          onClick={() => setValues(null)}
        >
          ביטול
        </button>
      </div>
    </form>
  );
}

function Section({
  title,
  children,
  empty,
  add,
  onApproveAll,
  disabled,
}: {
  title: string;
  children: ReactNode;
  empty?: boolean;
  /** Shown only in edit mode, where empty sections stay visible. */
  add?: ReactNode;
  /** Set while something in the section waits for approval. */
  onApproveAll?: () => void;
  disabled?: boolean;
}) {
  const mode = useContext(ModeContext);
  const canAdd = mode === 'edit' && Boolean(add);
  if (empty && !canAdd) return null;
  return (
    <section className="space-y-1 rounded-xl border bg-card p-3">
      <div className="flex min-h-7 items-center justify-between gap-2 px-1">
        <h3 className="text-xs font-semibold text-muted-foreground">{title}</h3>
        {onApproveAll && mode !== 'view' ? <ApproveAllButton onClick={onApproveAll} disabled={disabled} /> : null}
      </div>
      {empty ? null : <ul className="divide-y divide-border/60">{children}</ul>}
      {canAdd ? <div className="flex flex-wrap gap-1">{add}</div> : null}
    </section>
  );
}

// ---------------------------------------------------------------------------
// List helpers
// ---------------------------------------------------------------------------

type ListKey = 'serviceAreas' | 'pricing' | 'faqs' | 'policies' | 'advantages' | 'paymentMethods';

function replaceAt<T>(list: T[], index: number, next: T): T[] {
  return list.map((item, i) => (i === index ? next : item));
}

function removeAt<T>(list: T[], index: number): T[] {
  return list.filter((_, i) => i !== index);
}

// ---------------------------------------------------------------------------
// Review
// ---------------------------------------------------------------------------

interface KnowledgeReviewProps {
  knowledge: BusinessKnowledge;
  onChange: (next: BusinessKnowledge) => void;
  disabled?: boolean;
  /** Facts shown elsewhere on the page that also wait for approval. */
  otherPending?: number;
  /** Approve everything on the page. By default, everything here. */
  onApproveAll?: () => void;
}

export function KnowledgeReview({ mode = 'review', ...props }: KnowledgeReviewProps & { mode?: KnowledgeMode }) {
  return (
    <ModeContext.Provider value={mode}>
      <KnowledgeSections {...props} />
    </ModeContext.Provider>
  );
}

function KnowledgeSections({ knowledge, onChange, disabled, otherPending = 0, onApproveAll }: KnowledgeReviewProps) {
  const mode = useContext(ModeContext);
  const coverage = Math.round(knowledgeCoverage(approvedKnowledge(knowledge)) * 100);
  const gaps = useMemo(
    () =>
      knowledgeGaps(knowledge)
        .filter((topic) => ANSWERABLE_TOPICS.includes(topic) && GAP_QUESTIONS[topic])
        .slice(0, mode === 'edit' ? undefined : MAX_GAP_QUESTIONS),
    [knowledge, mode],
  );

  const pending = pendingKnowledge(knowledge);
  const pendingCount = pending.length + otherPending;

  function approve(ids: string[]) {
    onChange(confirmKnowledge(knowledge, ids));
  }

  /** "Approve all" for one section, only while something in it waits. */
  function approveTopics(...topics: string[]) {
    const ids = pending.filter((fact) => topics.includes(fact.topic)).map((fact) => fact.id);
    return ids.length ? () => approve(ids) : undefined;
  }

  function setList<K extends ListKey>(key: K, list: BusinessKnowledge[K]) {
    onChange({ ...knowledge, [key]: list });
  }

  function stringRows(key: 'serviceAreas' | 'advantages' | 'paymentMethods', label: string) {
    return knowledge[key].map((item, i) => (
      <ItemRow
        key={`${key}-${i}`}
        meta={item}
        disabled={disabled}
        fields={[{ key: 'value', label, value: item.value }]}
        onConfirm={() => setList(key, replaceAt(knowledge[key], i, confirmValue(item)))}
        onSave={(v) => v['value']?.trim() && setList(key, replaceAt(knowledge[key], i, ownerValue(v['value'].trim())))}
        onRemove={() => setList(key, removeAt(knowledge[key], i))}
      >
        {item.value}
      </ItemRow>
    ));
  }

  function addString(key: 'serviceAreas' | 'advantages' | 'paymentMethods', button: string, label: string) {
    return (
      <AddItem
        label={button}
        disabled={disabled}
        fields={[{ key: 'value', label }]}
        onAdd={(v) => setList(key, [...knowledge[key], ownerValue(v['value'])])}
      />
    );
  }

  const hours = knowledge.openingHours;
  const priceRange = knowledge.priceRange;
  const hasWhenWhere = Boolean(hours) || knowledge.serviceAreas.length > 0;
  const hasOffer =
    knowledge.pricing.length > 0 || Boolean(priceRange) || knowledge.paymentMethods.length > 0;
  const hasVoice =
    Boolean(knowledge.targetAudience) || knowledge.advantages.length > 0 || Boolean(knowledge.tone);

  return (
    <div className="space-y-3 text-start">
      <div className="space-y-1.5 rounded-xl border bg-primary/5 p-3">
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <Sparkles className="size-4 text-primary" aria-hidden />
            הסוכן שלך כבר יודע לענות על {coverage}% מהשאלות הנפוצות
          </span>
          <span className="tabular-nums text-muted-foreground">{coverage}%</span>
        </div>
        <Progress value={coverage} className="h-1.5" dir="ltr" aria-label={`כיסוי ידע ${coverage}%`} />
        <p className="text-xs text-muted-foreground">
          {mode === 'view'
            ? 'רק מי שמנהל את ההגדרות יכול לערוך את הידע.'
            : mode === 'edit'
              ? 'כל שינוי נשמר מיד, והסוכן משתמש בו כבר בתשובה הבאה.'
              : 'אשרו מה שנכון, תקנו מה שלא, וענו על השאלות למטה כדי שהסוכן ידע יותר.'}
        </p>
        {pendingCount > 0 && mode !== 'view' ? (
          <div className="flex flex-col gap-2 border-t pt-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">
              {pendingCount === 1 ? 'פרט אחד מחכה לאישור שלכם.' : `${pendingCount} פרטים מחכים לאישור שלכם.`}{' '}
              <span className="text-muted-foreground">כדאי לבדוק לפני שהסוכן עונה על סמך זה ללקוחות.</span>
            </p>
            <button
              type="button"
              disabled={disabled}
              onClick={onApproveAll ?? (() => approve(pending.map((fact) => fact.id)))}
              className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
            >
              אישור כל הפרטים
            </button>
          </div>
        ) : null}
      </div>

      <Section
        title="מתי ואיפה"
        disabled={disabled}
        onApproveAll={approveTopics('openingHours', 'serviceAreas')}
        empty={!hasWhenWhere}
        add={addString('serviceAreas', 'הוספת אזור שירות', 'אזור שירות')}
      >
        {hours ? (
          <ItemRow
            meta={hours}
            disabled={disabled}
            fields={[{ key: 'text', label: 'שעות פעילות', value: hours.value.text }]}
            onConfirm={() => onChange({ ...knowledge, openingHours: confirmValue(hours) })}
            onSave={(v) =>
              v['text']?.trim() && onChange({ ...knowledge, openingHours: ownerValue({ text: v['text'].trim() }) })
            }
            onRemove={() => onChange({ ...knowledge, openingHours: undefined })}
          >
            <span className="font-medium">שעות: </span>
            {hours.value.text}
          </ItemRow>
        ) : null}
        {stringRows('serviceAreas', 'אזור שירות')}
      </Section>

      <Section
        title="מה אתם מוכרים ובכמה"
        disabled={disabled}
        onApproveAll={approveTopics('pricing', 'paymentMethods')}
        empty={!hasOffer}
        add={
          <>
            <AddItem
              label="הוספת מחיר"
              disabled={disabled}
              fields={[
                { key: 'item', label: 'שירות או מוצר' },
                { key: 'price', label: 'מחיר, למשל 120 או 120–180' },
                { key: 'note', label: 'הערה (לא חובה)', optional: true },
              ]}
              onAdd={(v) => {
                const next: PriceItem = {
                  item: v['item'],
                  currency: 'ILS',
                  ...(parsePriceText(v['price']) ?? {}),
                  ...(v['note'] ? { note: v['note'] } : {}),
                };
                setList('pricing', [...knowledge.pricing, ownerValue(next)]);
              }}
            />
            {addString('paymentMethods', 'הוספת אמצעי תשלום', 'אמצעי תשלום')}
          </>
        }
      >
        {knowledge.pricing.map((item, i) => (
          <ItemRow
            key={`price-${i}`}
            meta={item}
            disabled={disabled}
            fields={[
              { key: 'item', label: 'שירות או מוצר', value: item.value.item },
              { key: 'price', label: 'מחיר', value: formatPrice(item.value), dir: 'ltr' },
              { key: 'note', label: 'הערה (לא חובה)', value: item.value.note ?? '' },
            ]}
            onConfirm={() => setList('pricing', replaceAt(knowledge.pricing, i, confirmValue(item)))}
            onSave={(v) => {
              const name = v['item']?.trim();
              if (!name) return;
              const next: PriceItem = {
                item: name,
                currency: item.value.currency,
                ...(parsePriceText(v['price'] ?? '') ?? {}),
                ...(v['note']?.trim() ? { note: v['note'].trim() } : {}),
              };
              setList('pricing', replaceAt(knowledge.pricing, i, ownerValue(next)));
            }}
            onRemove={() => setList('pricing', removeAt(knowledge.pricing, i))}
          >
            {item.value.item}
            {formatPrice(item.value) ? (
              <span className="ms-2 font-semibold tabular-nums" dir="ltr">
                {formatPrice(item.value)}
              </span>
            ) : null}
            {item.value.note ? <p className="text-xs text-muted-foreground">{item.value.note}</p> : null}
          </ItemRow>
        ))}
        {priceRange ? (
          <ItemRow
            meta={priceRange}
            disabled={disabled}
            fields={[{ key: 'value', label: 'טווח מחירים', value: priceRange.value }]}
            onConfirm={() => onChange({ ...knowledge, priceRange: confirmValue(priceRange) })}
            onSave={(v) => v['value']?.trim() && onChange({ ...knowledge, priceRange: ownerValue(v['value'].trim()) })}
            onRemove={() => onChange({ ...knowledge, priceRange: undefined })}
          >
            <span className="font-medium">טווח מחירים: </span>
            {priceRange.value}
          </ItemRow>
        ) : null}
        {stringRows('paymentMethods', 'אמצעי תשלום')}
      </Section>

      <Section
        title="שאלות נפוצות"
        disabled={disabled}
        onApproveAll={approveTopics('faqs')}
        empty={knowledge.faqs.length === 0}
        add={
          <AddItem
            label="הוספת שאלה ותשובה"
            disabled={disabled}
            fields={[
              { key: 'question', label: 'שאלה' },
              { key: 'answer', label: 'תשובה', multiline: true },
            ]}
            onAdd={(v) =>
              setList('faqs', [...knowledge.faqs, ownerValue({ question: v['question'], answer: v['answer'] })])
            }
          />
        }
      >
        {knowledge.faqs.map((item, i) => (
          <ItemRow
            key={`faq-${i}`}
            meta={item}
            disabled={disabled}
            fields={[
              { key: 'question', label: 'שאלה', value: item.value.question },
              { key: 'answer', label: 'תשובה', value: item.value.answer, multiline: true },
            ]}
            onConfirm={() => setList('faqs', replaceAt(knowledge.faqs, i, confirmValue(item)))}
            onSave={(v) => {
              const next: FaqItem = { question: v['question']?.trim() ?? '', answer: v['answer']?.trim() ?? '' };
              if (next.question && next.answer) setList('faqs', replaceAt(knowledge.faqs, i, ownerValue(next)));
            }}
            onRemove={() => setList('faqs', removeAt(knowledge.faqs, i))}
          >
            <p className="font-medium">{item.value.question}</p>
            <p className="text-muted-foreground">{item.value.answer}</p>
          </ItemRow>
        ))}
      </Section>

      <Section
        title="מדיניות"
        disabled={disabled}
        onApproveAll={approveTopics('policies')}
        empty={knowledge.policies.length === 0}
        add={
          <AddItem
            label="הוספת מדיניות"
            disabled={disabled}
            fields={[{ key: 'text', label: 'למשל: ביטול עד 24 שעות לפני ללא חיוב', multiline: true }]}
            onAdd={(v) =>
              setList('policies', [...knowledge.policies, ownerValue<PolicyItem>({ kind: 'other', text: v['text'] })])
            }
          />
        }
      >
        {knowledge.policies.map((item, i) => (
          <ItemRow
            key={`policy-${i}`}
            meta={item}
            disabled={disabled}
            fields={[{ key: 'text', label: POLICY_LABEL[item.value.kind], value: item.value.text, multiline: true }]}
            onConfirm={() => setList('policies', replaceAt(knowledge.policies, i, confirmValue(item)))}
            onSave={(v) => {
              const text = v['text']?.trim();
              if (!text) return;
              const next: PolicyItem = { kind: item.value.kind, text };
              setList('policies', replaceAt(knowledge.policies, i, ownerValue(next)));
            }}
            onRemove={() => setList('policies', removeAt(knowledge.policies, i))}
          >
            <span className="font-medium">{POLICY_LABEL[item.value.kind]}: </span>
            <span className="line-clamp-3">{item.value.text}</span>
          </ItemRow>
        ))}
      </Section>

      <Section
        title="למי אתם מדברים ואיך"
        disabled={disabled}
        onApproveAll={approveTopics('targetAudience', 'advantages', 'tone')}
        empty={!hasVoice}
        add={addString('advantages', 'הוספת יתרון', 'יתרון')}
      >
        {knowledge.targetAudience ? (
          <ItemRow
            meta={knowledge.targetAudience}
            disabled={disabled}
            fields={[{ key: 'value', label: 'קהל יעד', value: knowledge.targetAudience.value, multiline: true }]}
            onConfirm={() =>
              knowledge.targetAudience &&
              onChange({ ...knowledge, targetAudience: confirmValue(knowledge.targetAudience) })
            }
            onSave={(v) => v['value']?.trim() && onChange({ ...knowledge, targetAudience: ownerValue(v['value'].trim()) })}
            onRemove={() => onChange({ ...knowledge, targetAudience: undefined })}
          >
            <span className="font-medium">קהל יעד: </span>
            {knowledge.targetAudience.value}
          </ItemRow>
        ) : null}
        {stringRows('advantages', 'יתרון')}
        {knowledge.tone ? (
          <ItemRow
            meta={knowledge.tone}
            disabled={disabled}
            fields={[{ key: 'value', label: 'טון דיבור', value: knowledge.tone.value }]}
            onConfirm={() => knowledge.tone && onChange({ ...knowledge, tone: confirmValue(knowledge.tone) })}
            onSave={(v) => v['value']?.trim() && onChange({ ...knowledge, tone: ownerValue(v['value'].trim()) })}
            onRemove={() => onChange({ ...knowledge, tone: undefined })}
          >
            <span className="font-medium">טון: </span>
            {knowledge.tone.value}
          </ItemRow>
        ) : null}
      </Section>

      {mode === 'review' ? null : (
        <InstructionsSection knowledge={knowledge} onChange={onChange} disabled={disabled} />
      )}

      {gaps.length > 0 && mode !== 'view' ? (
        <GapQuestions
          gaps={gaps}
          disabled={disabled}
          onAnswer={(topic, answer) => onChange(answerGap(knowledge, topic, answer))}
        />
      ) : null}
    </div>
  );
}

/** How the agent behaves. Kept apart from the facts, and approved on its own. */
function InstructionsSection({ knowledge, onChange, disabled }: KnowledgeReviewProps) {
  const instructions = knowledge.instructions;
  const save = (text: string | undefined) => {
    if (text?.trim()) onChange({ ...knowledge, instructions: ownerValue(text.trim()) });
  };
  return (
    <Section
      title="איך הסוכן מתנהג"
      empty={!instructions}
      add={
        instructions ? undefined : (
          <AddItem
            label="הוספת הנחיות"
            disabled={disabled}
            fields={[{ key: 'value', label: 'למשל: לפנות בגוף ראשון רבים ולהציע תמיד לקבוע שיחה', multiline: true }]}
            onAdd={(v) => save(v['value'])}
          />
        )
      }
    >
      {instructions ? (
        <ItemRow
          meta={instructions}
          disabled={disabled}
          fields={[{ key: 'value', label: 'הנחיות', value: instructions.value, multiline: true }]}
          onConfirm={() => onChange({ ...knowledge, instructions: confirmValue(instructions) })}
          onSave={(v) => save(v['value'])}
          onRemove={() => onChange({ ...knowledge, instructions: undefined })}
        >
          <p className="mb-1 text-xs text-muted-foreground">
            {instructions.verified
              ? 'הנחיות לשיחה בלבד. מחירים, שעות ופרטים הסוכן לוקח מהסעיפים למעלה.'
              : 'הצעה שנכתבה אוטומטית. הסוכן ישתמש בה רק אחרי שתאשרו.'}
          </p>
          <p className="max-h-60 overflow-y-auto whitespace-pre-wrap">{instructions.value}</p>
        </ItemRow>
      ) : null}
    </Section>
  );
}

function GapQuestions({
  gaps,
  onAnswer,
  disabled,
}: {
  gaps: KnowledgeTopic[];
  onAnswer: (topic: KnowledgeTopic, answer: string) => void;
  disabled?: boolean;
}) {
  const [answers, setAnswers] = useState<Partial<Record<KnowledgeTopic, string>>>({});

  return (
    <section className="space-y-2.5 rounded-xl border border-dashed p-3">
      <div>
        <h3 className="text-sm font-semibold">כמה שאלות קצרות כדי שהסוכן יכיר אתכם טוב יותר</h3>
        <p className="text-xs text-muted-foreground">אפשר לדלג. כל תשובה נכנסת מיד לידע של הסוכן.</p>
      </div>
      {gaps.map((topic) => {
        const copy = GAP_QUESTIONS[topic];
        if (!copy) return null;
        const value = answers[topic] ?? '';
        const submit = () => {
          if (!value.trim()) return;
          onAnswer(topic, value);
          setAnswers((a) => ({ ...a, [topic]: '' }));
        };
        return (
          <form
            key={topic}
            className="space-y-1"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <label htmlFor={`gap-${topic}`} className="text-sm font-medium">
              {copy.question}
            </label>
            <div className="flex gap-1.5">
              <Input
                id={`gap-${topic}`}
                className="h-9 text-sm"
                placeholder={copy.placeholder}
                value={value}
                disabled={disabled}
                onChange={(e) => setAnswers((a) => ({ ...a, [topic]: e.target.value }))}
              />
              <button
                type="submit"
                disabled={disabled || !value.trim()}
                className="shrink-0 rounded-md border px-3 text-xs font-semibold transition-colors hover:bg-muted disabled:opacity-50"
              >
                הוספה
              </button>
            </div>
          </form>
        );
      })}
    </section>
  );
}
