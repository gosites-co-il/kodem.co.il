import type { WorkspaceId } from './ids';

/**
 * One charge to a workspace, with the document issued for it. Entered by a
 * platform admin: Kodem does not collect payments or issue documents itself.
 * One row per charge, so sums never count an invoice and its receipt twice.
 */
export interface BillingRecord {
  id: string;
  workspaceId: WorkspaceId;
  description: string;
  /** Total charged, VAT included, in agorot. */
  amount: number;
  currency: 'ILS';
  status: BillingRecordStatus;
  /** The charge date, YYYY-MM-DD. */
  chargedOn: string;
  paymentMethod: BillingPaymentMethod | null;
  documentType: BillingDocumentType | null;
  documentNumber: string | null;
  documentUrl: string | null;
  createdAt: string;
}

export const BILLING_RECORD_STATUSES = ['open', 'paid', 'refunded', 'canceled'] as const;
export type BillingRecordStatus = (typeof BILLING_RECORD_STATUSES)[number];

export const BILLING_DOCUMENT_TYPES = ['invoice', 'receipt', 'invoice_receipt', 'credit_note'] as const;
export type BillingDocumentType = (typeof BILLING_DOCUMENT_TYPES)[number];

export const BILLING_PAYMENT_METHODS = ['card', 'bank_transfer', 'paypal', 'bit', 'cash', 'other'] as const;
export type BillingPaymentMethod = (typeof BILLING_PAYMENT_METHODS)[number];

export type BillingRecordInput = Omit<BillingRecord, 'id' | 'workspaceId' | 'currency' | 'createdAt'>;

export type BillingRecordValidation =
  | { ok: true; record: BillingRecordInput }
  | { ok: false; message: string };

const MAX_AMOUNT_AGOROT = 1_000_000_00;

/** Check a record from the admin form. Returns a Hebrew message for the first problem. */
export function validateBillingRecord(input: unknown): BillingRecordValidation {
  if (!input || typeof input !== 'object') return fail('נתוני החיוב חסרים');
  const raw = input as Record<string, unknown>;

  const description = trimmed(raw['description']);
  if (!description || description.length > 200) return fail('תיאור חובה (עד 200 תווים)');

  const amount = raw['amount'];
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0 || amount > MAX_AMOUNT_AGOROT) {
    return fail('סכום לא תקין');
  }
  if (!isOneOf(BILLING_RECORD_STATUSES, raw['status'])) return fail('סטטוס לא תקין');

  const chargedOn = trimmed(raw['chargedOn']);
  if (!isCalendarDate(chargedOn)) return fail('תאריך לא תקין');

  const paymentMethod = optionalOneOf(BILLING_PAYMENT_METHODS, raw['paymentMethod']);
  if (paymentMethod === undefined) return fail('אמצעי תשלום לא תקין');
  const documentType = optionalOneOf(BILLING_DOCUMENT_TYPES, raw['documentType']);
  if (documentType === undefined) return fail('סוג מסמך לא תקין');
  const documentNumber = trimmed(raw['documentNumber']) || null;
  if (documentNumber && documentNumber.length > 60) return fail('מספר מסמך: עד 60 תווים');
  const documentUrl = trimmed(raw['documentUrl']) || null;
  if (documentUrl && !isHttpsUrl(documentUrl)) return fail('קישור למסמך חייב להתחיל ב-https');
  if (!documentType && (documentNumber || documentUrl)) return fail('בחרו סוג מסמך');

  return {
    ok: true,
    record: {
      description,
      amount,
      status: raw['status'],
      chargedOn,
      paymentMethod,
      documentType,
      documentNumber,
      documentUrl,
    },
  };
}

function fail(message: string): BillingRecordValidation {
  return { ok: false, message };
}

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isOneOf<T extends string>(options: readonly T[], value: unknown): value is T {
  return options.includes(value as T);
}

/** null when left empty, undefined when it is not one of the options. */
function optionalOneOf<T extends string>(options: readonly T[], value: unknown): T | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  return isOneOf(options, value) ? value : undefined;
}

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** The link is opened from the admin page, so no javascript: or plain http. */
function isHttpsUrl(value: string): boolean {
  if (value.length > 2000) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}
