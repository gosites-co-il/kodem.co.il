'use client';

import { useState } from 'react';
import { Pencil } from 'lucide-react';
import type { BusinessDetails } from '@kodem/contracts';
import { cn } from '@kodem/design-system/lib/utils';
import { BusinessDetailsForm } from '../../business/business-details-form';

const ROWS: { key: keyof BusinessDetails; label: string; ltr?: boolean; wide?: boolean }[] = [
  { key: 'name', label: 'שם' },
  { key: 'industry', label: 'תחום' },
  { key: 'website', label: 'אתר', ltr: true },
  { key: 'phones', label: 'טלפון', ltr: true },
  { key: 'emails', label: 'אימייל', ltr: true },
  { key: 'addresses', label: 'כתובת' },
  { key: 'description', label: 'תיאור', wide: true },
  { key: 'services', label: 'שירותים', wide: true },
  { key: 'products', label: 'מוצרים', wide: true },
];

/** The basic details on the approval screen: approve them together, or correct them. */
export function DetailsReview({
  details,
  pending,
  onApprove,
  onSave,
  disabled,
}: {
  details: BusinessDetails;
  /** Details that wait for approval. */
  pending: readonly string[];
  onApprove: () => void;
  onSave: (details: BusinessDetails) => void;
  disabled: boolean;
}) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <BusinessDetailsForm
        details={details}
        saving={disabled}
        onSave={(next) => {
          onSave(next);
          setEditing(false);
        }}
        onCancel={() => setEditing(false)}
      />
    );
  }

  return (
    <section className="space-y-2 rounded-xl border bg-card p-3">
      <div className="flex min-h-7 items-center justify-between gap-2 px-1">
        <h3 className="text-xs font-semibold text-muted-foreground">פרטי העסק</h3>
        <div className="flex gap-1">
          {pending.length > 0 ? (
            <button
              type="button"
              disabled={disabled}
              onClick={onApprove}
              className="rounded-md px-2 py-1 text-xs font-semibold text-primary transition-colors hover:bg-muted disabled:opacity-50"
            >
              אישור הכול
            </button>
          ) : null}
          <button
            type="button"
            disabled={disabled}
            onClick={() => setEditing(true)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <Pencil className="size-3.5" aria-hidden />
            עריכה
          </button>
        </div>
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 px-1 sm:grid-cols-2">
        {ROWS.map(({ key, label, ltr, wide }) => {
          const value = details[key];
          const text = Array.isArray(value) ? value.join(', ') : value;
          if (!text) return null;
          return (
            <div key={key} className={cn('min-w-0 space-y-0.5', wide && 'sm:col-span-2')}>
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                {label}
                {pending.includes(key) ? <span className="text-amber-700">· ממתין לאישור</span> : null}
              </dt>
              <dd className="break-words text-sm leading-relaxed">
                <span dir={ltr ? 'ltr' : undefined}>{text}</span>
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
