'use client';

import { useState, type FormEvent } from 'react';
import type { BusinessDetails } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { Input } from '@kodem/design-system/components/ui/input';
import { Textarea } from '@kodem/design-system/components/ui/textarea';

type Key = keyof BusinessDetails;

const FIELDS: { key: Key; label: string; multiline?: boolean; ltr?: boolean; hint?: string }[] = [
  { key: 'name', label: 'שם העסק' },
  { key: 'industry', label: 'תחום' },
  { key: 'description', label: 'תיאור', multiline: true },
  { key: 'phones', label: 'טלפונים', multiline: true, ltr: true, hint: 'כל טלפון בשורה' },
  { key: 'emails', label: 'אימיילים', multiline: true, ltr: true, hint: 'כל אימייל בשורה' },
  { key: 'addresses', label: 'כתובות', multiline: true, hint: 'כל כתובת בשורה' },
  { key: 'website', label: 'אתר', ltr: true },
  { key: 'services', label: 'שירותים', multiline: true, hint: 'כל שירות בשורה' },
  { key: 'products', label: 'מוצרים', multiline: true, hint: 'כל מוצר בשורה' },
];

function toText(value: string | string[]): string {
  return Array.isArray(value) ? value.join('\n') : value;
}

export function BusinessDetailsForm({
  details,
  saving,
  onSave,
  onCancel,
}: {
  details: BusinessDetails;
  saving: boolean;
  onSave: (next: BusinessDetails) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(FIELDS.map(({ key }) => [key, toText(details[key])])),
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    const lines = (key: Key) => (values[key] ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
    const line = (key: Key) => (values[key] ?? '').trim();
    onSave({
      name: line('name'),
      industry: line('industry'),
      description: line('description'),
      website: line('website'),
      phones: lines('phones'),
      emails: lines('emails'),
      addresses: lines('addresses'),
      services: lines('services'),
      products: lines('products'),
    });
  }

  return (
    <form className="space-y-4 rounded-xl border bg-card p-4" onSubmit={submit}>
      <div>
        <h2 className="text-lg font-semibold">עריכת פרטי העסק</h2>
        <p className="text-sm text-muted-foreground">
          השמירה מאשרת את כל הפרטים כאן. סנכרון עתידי לא ישנה אותם.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map(({ key, label, multiline, ltr, hint }) => {
          const common = {
            id: `business-${key}`,
            value: values[key] ?? '',
            disabled: saving,
            dir: ltr ? ('ltr' as const) : undefined,
            'aria-describedby': hint ? `business-${key}-hint` : undefined,
            onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value })),
          };
          return (
            <div key={key} className={key === 'description' ? 'space-y-1.5 sm:col-span-2' : 'space-y-1.5'}>
              <label htmlFor={common.id} className="text-sm font-medium">
                {label}
              </label>
              {multiline ? <Textarea rows={3} {...common} /> : <Input required={key === 'name'} {...common} />}
              {hint ? (
                <p id={`business-${key}-hint`} className="text-xs text-muted-foreground">
                  {hint}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? 'שומרים…' : 'שמירה'}
        </Button>
        <Button type="button" variant="ghost" disabled={saving} onClick={onCancel}>
          ביטול
        </Button>
      </div>
    </form>
  );
}
