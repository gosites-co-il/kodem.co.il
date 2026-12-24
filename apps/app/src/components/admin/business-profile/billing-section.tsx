'use client';

import { useState } from 'react';
import {
  agorotToIls,
  type AdminBusinessProfile,
  type BillingDocumentType,
  type BillingPaymentMethod,
  type BillingRecord,
  type BillingRecordInput,
  type BillingRecordStatus,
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
import { Status } from '@kodem/design-system/components/ui/status';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@kodem/design-system/components/ui/table';
import { api, isApiError } from '../../../lib/api';
import { formatAgorot, formatDate } from '../format';
import { DOCUMENT_LABELS, PAYMENT_LABELS, RECORD_STATUS } from '../labels';
import { Empty, Section } from './section';

type Form = {
  description: string;
  amount: string;
  status: BillingRecordStatus;
  chargedOn: string;
  paymentMethod: BillingPaymentMethod | '';
  documentType: BillingDocumentType | '';
  documentNumber: string;
  documentUrl: string;
};

function toForm(record?: BillingRecord): Form {
  return {
    description: record?.description ?? '',
    amount: record ? String(agorotToIls(record.amount)) : '',
    status: record?.status ?? 'paid',
    chargedOn:
      record?.chargedOn ??
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()),
    paymentMethod: record?.paymentMethod ?? '',
    documentType: record?.documentType ?? '',
    documentNumber: record?.documentNumber ?? '',
    documentUrl: record?.documentUrl ?? '',
  };
}

function toInput(form: Form): BillingRecordInput {
  return {
    ...form,
    amount: Math.round(Number(form.amount) * 100),
    paymentMethod: form.paymentMethod || null,
    documentType: form.documentType || null,
    documentNumber: form.documentNumber || null,
    documentUrl: form.documentUrl || null,
  };
}

export function BillingSection({
  workspaceId,
  billing,
  onChange,
}: {
  workspaceId: string;
  billing: AdminBusinessProfile['billing'];
  onChange: (profile: AdminBusinessProfile) => void;
}) {
  const [editing, setEditing] = useState<BillingRecord | 'new' | null>(null);
  const [form, setForm] = useState<Form>(toForm);
  const [deleting, setDeleting] = useState<BillingRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function openForm(record?: BillingRecord) {
    setForm(toForm(record));
    setError(null);
    setEditing(record ?? 'new');
  }

  async function run(action: () => Promise<AdminBusinessProfile>, failure: string) {
    setBusy(true);
    setError(null);
    try {
      onChange(await action());
      setEditing(null);
      setDeleting(null);
    } catch (err) {
      setError(isApiError(err) ? err.message : failure);
    } finally {
      setBusy(false);
    }
  }

  function save(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const input = toInput(form);
    void run(
      () =>
        editing === 'new'
          ? api.adminCreateBillingRecord(workspaceId, input)
          : api.adminUpdateBillingRecord(workspaceId, editing.id, input),
      'שמירת החיוב נכשלה',
    );
  }

  return (
    <Section
      title="תשלומים, חשבוניות וקבלות"
      action={
        <Button type="button" size="sm" variant="outline" onClick={() => openForm()}>
          הוספת חיוב
        </Button>
      }
    >
      {billing.records.length === 0 ? (
        <Empty>
          עדיין לא נרשמו חיובים. אין כרגע חיבור לסליקה, ולכן תשלומים ומסמכים נרשמים כאן ידנית.
        </Empty>
      ) : (
        <>
          <p className="text-sm">
            שולם: <strong>{formatAgorot(billing.paidTotal)}</strong>
            {billing.openTotal > 0 ? (
              <>
                {' '}
                · פתוח לתשלום: <strong>{formatAgorot(billing.openTotal)}</strong>
              </>
            ) : null}
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-start">תאריך</TableHead>
                <TableHead className="text-start">תיאור</TableHead>
                <TableHead className="text-start">סכום</TableHead>
                <TableHead className="text-start">סטטוס</TableHead>
                <TableHead className="text-start">מסמך</TableHead>
                <TableHead className="text-start">פעולות</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {billing.records.map((record) => (
                <TableRow key={record.id}>
                  <TableCell className="whitespace-nowrap">{formatDate(record.chargedOn)}</TableCell>
                  <TableCell>
                    {record.description}
                    {record.paymentMethod ? (
                      <div className="text-xs text-muted-foreground">
                        {PAYMENT_LABELS[record.paymentMethod]}
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-medium">
                    {formatAgorot(record.amount)}
                  </TableCell>
                  <TableCell>
                    <Status {...RECORD_STATUS[record.status]} />
                  </TableCell>
                  <TableCell>
                    <DocumentCell record={record} />
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`עריכת ${record.description}`}
                        onClick={() => openForm(record)}
                      >
                        עריכה
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        aria-label={`מחיקת ${record.description}`}
                        onClick={() => {
                          setError(null);
                          setDeleting(record);
                        }}
                      >
                        מחיקה
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}

      <Dialog open={editing !== null} onOpenChange={(open) => !open && !busy && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader className="text-start sm:text-start">
            <DialogTitle>{editing === 'new' ? 'הוספת חיוב' : 'עריכת חיוב'}</DialogTitle>
            <DialogDescription>
              רישום בלבד. השמירה לא גובה כסף ולא מפיקה חשבונית.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="billing-description">תיאור</Label>
              <Input
                id="billing-description"
                required
                maxLength={200}
                value={form.description}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="billing-amount">סכום בש״ח, כולל מע״מ</Label>
              <Input
                id="billing-amount"
                type="number"
                dir="ltr"
                required
                min="0.01"
                step="0.01"
                value={form.amount}
                onChange={(event) => setForm({ ...form, amount: event.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="billing-date">תאריך</Label>
              <Input
                id="billing-date"
                type="date"
                required
                value={form.chargedOn}
                onChange={(event) => setForm({ ...form, chargedOn: event.target.value })}
              />
            </div>
            <Choice
              id="billing-status"
              label="סטטוס"
              value={form.status}
              options={Object.entries(RECORD_STATUS).map(([value, { label }]) => [value, label])}
              onChange={(value) => setForm({ ...form, status: value as BillingRecordStatus })}
            />
            <Choice
              id="billing-method"
              label="אמצעי תשלום"
              value={form.paymentMethod}
              options={[['', 'לא צוין'], ...Object.entries(PAYMENT_LABELS)]}
              onChange={(value) =>
                setForm({ ...form, paymentMethod: value as BillingPaymentMethod | '' })
              }
            />
            <Choice
              id="billing-document"
              label="סוג מסמך"
              value={form.documentType}
              options={[['', 'ללא מסמך'], ...Object.entries(DOCUMENT_LABELS)]}
              onChange={(value) =>
                setForm({
                  ...form,
                  documentType: value as BillingDocumentType | '',
                  ...(value ? {} : { documentNumber: '', documentUrl: '' }),
                })
              }
            />
            <div className="grid gap-1.5">
              <Label htmlFor="billing-number">מספר מסמך</Label>
              <Input
                id="billing-number"
                dir="ltr"
                maxLength={60}
                disabled={!form.documentType}
                value={form.documentNumber}
                onChange={(event) => setForm({ ...form, documentNumber: event.target.value })}
              />
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="billing-url">קישור למסמך</Label>
              <Input
                id="billing-url"
                type="url"
                dir="ltr"
                placeholder="https://"
                disabled={!form.documentType}
                value={form.documentUrl}
                onChange={(event) => setForm({ ...form, documentUrl: event.target.value })}
              />
            </div>
            <FormError message={error} />
            <DialogFooter className="sm:col-span-2">
              <Button type="submit" disabled={busy}>
                {busy ? 'שומר…' : 'שמירה'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && !busy && setDeleting(null)}>
        <DialogContent>
          <DialogHeader className="text-start sm:text-start">
            <DialogTitle>מחיקת חיוב</DialogTitle>
            <DialogDescription>
              {deleting
                ? `הרישום "${deleting.description}" על סך ${formatAgorot(deleting.amount)} יימחק ולא ניתן לשחזר אותו.`
                : null}
            </DialogDescription>
          </DialogHeader>
          <FormError message={error} />
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => setDeleting(null)}>
              ביטול
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() =>
                deleting &&
                void run(
                  () => api.adminDeleteBillingRecord(workspaceId, deleting.id),
                  'מחיקת החיוב נכשלה',
                )
              }
            >
              מחיקה
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

function DocumentCell({ record }: { record: BillingRecord }) {
  if (!record.documentType) return <span className="text-muted-foreground">אין</span>;
  const label = [DOCUMENT_LABELS[record.documentType], record.documentNumber].filter(Boolean).join(' ');
  if (!record.documentUrl) return <>{label}</>;
  return (
    <a
      href={record.documentUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="underline underline-offset-4"
    >
      {label}
    </a>
  );
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-sm text-destructive sm:col-span-2">
      {message}
    </p>
  );
}

function Choice({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: [value: string, label: string][];
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        className="h-10 rounded-md border bg-background px-3 text-sm"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </select>
    </div>
  );
}
