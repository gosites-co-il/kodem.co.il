'use client';

import { FormEvent, useEffect, useState } from 'react';
import { resolveLeadStage, type CrmStage } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { Input } from '@kodem/design-system/components/ui/input';
import { Label } from '@kodem/design-system/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@kodem/design-system/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@kodem/design-system/components/ui/sheet';
import { Textarea } from '@kodem/design-system/components/ui/textarea';
import { api, isApiError, type MemberListItem } from '../../../lib/api';
import type { Lead } from '../../../lib/crm';

const NO_ASSIGNEE = '__none';

/** Create a lead (no `lead`) or quickly edit one, in a side sheet. */
export function LeadSheet({
  open,
  lead,
  stages,
  members,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  lead: Lead | null;
  stages: readonly CrmStage[];
  members: MemberListItem[];
  onOpenChange: (open: boolean) => void;
  onSaved: (lead: Lead) => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [source, setSource] = useState('');
  const [notes, setNotes] = useState('');
  const [stage, setStage] = useState('');
  const [assignee, setAssignee] = useState(NO_ASSIGNEE);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(lead?.name ?? '');
    setPhone(lead?.phone ?? '');
    setEmail(lead?.email ?? '');
    setSource(lead?.source ?? '');
    setNotes(lead?.notes ?? '');
    setStage(lead ? resolveLeadStage(lead.status, stages).id : (stages[0]?.id ?? ''));
    setAssignee(lead?.assigneeId ?? NO_ASSIGNEE);
    setError(null);
  }, [open, lead, stages]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    const fields = {
      name: name.trim(),
      phone: phone.trim() || undefined,
      email: email.trim() || undefined,
      source: source.trim() || undefined,
      notes: notes.trim() || undefined,
      status: stage || undefined,
    };
    try {
      let saved = lead
        ? (await api.updateCrmLead(lead.id, fields)).lead
        : (await api.createCrmLead({ ...fields, source: fields.source ?? 'manual' })).lead;
      const nextAssignee = assignee === NO_ASSIGNEE ? null : assignee;
      if ((saved.assigneeId ?? null) !== nextAssignee) {
        saved = (await api.assignCrmLead(saved.id, nextAssignee)).lead;
      }
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      setError(isApiError(err) ? err.message : 'השמירה נכשלה');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex w-full flex-col overflow-y-auto sm:max-w-md">
        <SheetHeader className="text-start">
          <SheetTitle>{lead ? 'עריכת ליד' : 'ליד חדש'}</SheetTitle>
          <SheetDescription>
            {lead ? 'שינויים נשמרים בכרטיס הליד.' : 'שם הוא שדה החובה היחיד.'}
          </SheetDescription>
        </SheetHeader>
        <form id="lead-sheet-form" className="flex flex-1 flex-col gap-4 py-4" onSubmit={submit}>
          <SheetField id="ls-name" label="שם" value={name} onChange={setName} required />
          <SheetField id="ls-phone" label="טלפון" value={phone} onChange={setPhone} dir="ltr" type="tel" />
          <SheetField id="ls-email" label="אימייל" value={email} onChange={setEmail} dir="ltr" type="email" />
          <div className="space-y-1.5">
            <Label>שלב</Label>
            <Select value={stage} onValueChange={setStage}>
              <SelectTrigger aria-label="שלב">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {stages.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>אחראי</Label>
            <Select value={assignee} onValueChange={setAssignee}>
              <SelectTrigger aria-label="אחראי">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_ASSIGNEE}>ללא אחראי</SelectItem>
                {lead?.assigneeId && !members.some((m) => m.userId === lead.assigneeId) ? (
                  <SelectItem value={lead.assigneeId}>חבר צוות לשעבר</SelectItem>
                ) : null}
                {members.map((m) => (
                  <SelectItem key={m.userId} value={m.userId}>
                    {m.name || m.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <SheetField id="ls-source" label="מקור" value={source} onChange={setSource} />
          <div className="space-y-1.5">
            <Label htmlFor="ls-notes">הערות</Label>
            <Textarea id="ls-notes" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </form>
        <SheetFooter className="mt-auto gap-2">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            ביטול
          </Button>
          <Button type="submit" form="lead-sheet-form" disabled={saving || !name.trim()}>
            {saving ? 'שומר...' : lead ? 'שמירה' : 'צור ליד'}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function SheetField({
  id,
  label,
  value,
  onChange,
  required,
  type = 'text',
  dir,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  type?: string;
  dir?: 'ltr';
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      <Input id={id} type={type} dir={dir} value={value} required={required} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
