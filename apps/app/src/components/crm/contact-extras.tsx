'use client';

import type { ContactFieldValue, CrmSettings } from '@kodem/contracts';
import { Input } from '@kodem/design-system/components/ui/input';
import { Label } from '@kodem/design-system/components/ui/label';

/** Group chips and the owner-visible custom fields of a contact. */
export function ContactExtras({
  settings,
  groupIds,
  fieldValues,
  onGroupsChange,
  onFieldChange,
}: {
  settings: CrmSettings | null;
  groupIds: string[];
  fieldValues: Record<string, ContactFieldValue>;
  onGroupsChange: (next: string[]) => void;
  onFieldChange: (fieldId: string, value: string) => void;
}) {
  const groups = settings?.groups ?? [];
  const fields = (settings?.fields ?? []).filter((field) => field.active && !field.aiOnly);

  return (
    <>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">קבוצות</legend>
        {groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            אין קבוצות עדיין. אפשר להגדיר אותן בהגדרות ← CRM.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {groups.map((group) => {
              const selected = groupIds.includes(group.id);
              return (
                <button
                  key={group.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    onGroupsChange(selected ? groupIds.filter((id) => id !== group.id) : [...groupIds, group.id])
                  }
                  className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    selected ? 'border-transparent text-white' : 'border-border bg-background hover:bg-muted'
                  }`}
                  style={selected ? { backgroundColor: group.color } : undefined}
                >
                  {!selected ? (
                    <span className="size-2 rounded-full" style={{ backgroundColor: group.color }} aria-hidden />
                  ) : null}
                  {group.name}
                </button>
              );
            })}
          </div>
        )}
      </fieldset>
      {fields.map((field) => (
        <div key={field.id} className="space-y-1.5">
          <Label htmlFor={`cf-${field.id}`}>{field.name}</Label>
          <Input
            id={`cf-${field.id}`}
            type={field.type === 'number' ? 'number' : 'text'}
            inputMode={field.type === 'number' ? 'decimal' : undefined}
            value={fieldValues[field.id] === undefined ? '' : String(fieldValues[field.id])}
            onChange={(event) => onFieldChange(field.id, event.target.value)}
          />
        </div>
      ))}
    </>
  );
}

/** What to send for the visible fields: a value, or null to clear it. */
export function visibleFieldPatch(
  settings: CrmSettings | null,
  values: Record<string, ContactFieldValue>,
): Record<string, ContactFieldValue | null> {
  const patch: Record<string, ContactFieldValue | null> = {};
  for (const field of settings?.fields ?? []) {
    if (!field.active || field.aiOnly) continue;
    const value = values[field.id];
    patch[field.id] = value === undefined || value === '' ? null : value;
  }
  return patch;
}
