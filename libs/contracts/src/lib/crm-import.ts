/**
 * CSV import of leads and contacts: parsing, column detection and the
 * normalizing used to find duplicates. Pure; the browser parses the file for
 * the preview and the server validates and dedupes the rows it receives.
 */

export const CRM_IMPORT_MAX_ROWS = 5000;
/** Rows per request; the client sends a big file in chunks. */
export const CRM_IMPORT_CHUNK_SIZE = 500;
export const CRM_IMPORT_MAX_NOTES = 2000;

export type CrmImportKind = 'leads' | 'contacts';
export type CrmImportField = 'name' | 'phone' | 'email' | 'notes' | 'source' | 'skip';

export interface CrmImportRow {
  name?: string;
  phone?: string;
  email?: string;
  notes?: string;
  source?: string;
}

export interface CrmImportRequest {
  kind: CrmImportKind;
  rows: CrmImportRow[];
  /** Number of the first row in the file (for messages about skipped rows). */
  firstRow?: number;
}

export type CrmImportSkipReason = 'empty' | 'duplicate_in_file' | 'invalid_email';

export interface CrmImportResult {
  created: number;
  /** Rows that matched a record already in the workspace (same phone or email). */
  existing: number;
  /** Existing records that got a missing phone, email or notes from the file. */
  updated: number;
  skipped: number;
  /** Up to 50 skipped rows with the reason, by row number in the file. */
  skippedRows: Array<{ row: number; reason: CrmImportSkipReason }>;
}

export const CRM_IMPORT_SKIP_LABELS: Record<CrmImportSkipReason, string> = {
  empty: 'אין שם, טלפון או אימייל',
  duplicate_in_file: 'מופיע כבר בקובץ',
  invalid_email: 'אימייל לא תקין ואין טלפון',
};

/**
 * Parse CSV text: BOM, quoted fields with commas, quotes ("") and line
 * breaks, CRLF/LF, and the delimiter (comma, semicolon or tab) taken from
 * the first line. Blank lines are dropped.
 */
export function parseCsv(text: string): string[][] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const firstLine = source.slice(0, source.search(/\r?\n|$/));
  const delimiter = [',', ';', '\t'].reduce(
    (best, d) => (countOutsideQuotes(firstLine, d) > countOutsideQuotes(firstLine, best) ? d : best),
    ',',
  );

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows
    .map((cells) => cells.map((cell) => cell.trim()))
    .filter((cells) => cells.some((cell) => cell !== ''));
}

function countOutsideQuotes(line: string, ch: string): number {
  let count = 0;
  let quoted = false;
  for (const c of line) {
    if (c === '"') quoted = !quoted;
    else if (c === ch && !quoted) count++;
  }
  return count;
}

const HEADER_HINTS: Array<[Exclude<CrmImportField, 'skip'>, RegExp]> = [
  ['email', /e-?mail|מייל|דוא"?ל|דואר/i],
  ['phone', /phone|mobile|tel|cell|טלפון|נייד|פלאפון|סלולרי|מספר/i],
  ['notes', /note|comment|remark|description|הערה|הערות|תיאור|פירוט/i],
  ['source', /source|channel|מקור|ערוץ/i],
  ['name', /name|full ?name|contact|client|customer|שם|לקוח|איש קשר/i],
];

/** Field for each column from its header; unrecognized columns are skipped. */
export function detectCsvColumns(headers: string[]): CrmImportField[] {
  const used = new Set<CrmImportField>();
  return headers.map((header) => {
    const hit = HEADER_HINTS.find(([field, re]) => !used.has(field) && re.test(header));
    if (!hit) return 'skip';
    used.add(hit[0]);
    return hit[0];
  });
}

/**
 * Whether the first row looks like headers rather than data: no cell is an
 * email or a phone number.
 */
export function csvHasHeader(firstRow: string[]): boolean {
  return !firstRow.some((cell) => looksLikeEmail(cell) || normalizePhone(cell).length >= 9);
}

/** Rows as import rows, using the chosen field per column. */
export function mapCsvRows(rows: string[][], columns: CrmImportField[]): CrmImportRow[] {
  return rows.map((cells) => {
    const out: CrmImportRow = {};
    columns.forEach((field, index) => {
      const value = cells[index]?.trim();
      if (!value || field === 'skip') return;
      out[field] = out[field] ? `${out[field]} ${value}` : value;
    });
    return out;
  });
}

/** Digits for matching: Israeli +972 / 972 numbers become 0…. */
export function normalizePhone(value: string | undefined | null): string {
  const digits = (value ?? '').replace(/\D/g, '');
  if (digits.startsWith('972') && digits.length >= 11) return `0${digits.slice(3)}`;
  return digits;
}

export function normalizeEmail(value: string | undefined | null): string {
  return (value ?? '').trim().toLowerCase();
}

export function looksLikeEmail(value: string | undefined | null): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((value ?? '').trim());
}

/** A lead or contact already in the workspace, for matching. */
export interface CrmImportExisting {
  id: string;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
}

export interface CrmImportPlan {
  creates: Array<{ name: string; phone?: string; email?: string; notes?: string; source?: string }>;
  /** Fill in what the existing record is missing; never overwrite. */
  updates: Array<{ id: string; phone?: string; email?: string; notes?: string }>;
  skippedRows: Array<{ row: number; reason: CrmImportSkipReason }>;
  /** Rows that matched an existing record. */
  existing: number;
}

/**
 * Decide per row: create, fill in an existing record (same phone or email)
 * or skip. Rows that repeat an earlier row of the same file are skipped.
 */
export function planCrmImport(
  rows: CrmImportRow[],
  existing: CrmImportExisting[],
  firstRow = 1,
): CrmImportPlan {
  const byPhone = new Map<string, CrmImportExisting>();
  const byEmail = new Map<string, CrmImportExisting>();
  for (const record of existing) {
    const phone = normalizePhone(record.phone);
    const email = normalizeEmail(record.email);
    if (phone.length >= 7 && !byPhone.has(phone)) byPhone.set(phone, record);
    if (email && !byEmail.has(email)) byEmail.set(email, record);
  }

  const plan: CrmImportPlan = { creates: [], updates: [], skippedRows: [], existing: 0 };
  const seenPhones = new Set<string>();
  const seenEmails = new Set<string>();
  const updates = new Map<string, CrmImportPlan['updates'][number]>();

  rows.forEach((row, index) => {
    const rowNumber = firstRow + index;
    const name = clean(row.name, 200);
    const rawEmail = clean(row.email, 320);
    const email = rawEmail && looksLikeEmail(rawEmail) ? rawEmail : undefined;
    const phone = clean(row.phone, 40);
    const notes = row.notes?.trim().slice(0, CRM_IMPORT_MAX_NOTES) || undefined;
    const source = clean(row.source, 60);
    const phoneKey = normalizePhone(phone);
    const emailKey = normalizeEmail(email);

    if (!name && !phone && !email) {
      plan.skippedRows.push({ row: rowNumber, reason: rawEmail ? 'invalid_email' : 'empty' });
      return;
    }
    if ((phoneKey.length >= 7 && seenPhones.has(phoneKey)) || (emailKey && seenEmails.has(emailKey))) {
      plan.skippedRows.push({ row: rowNumber, reason: 'duplicate_in_file' });
      return;
    }
    if (phoneKey.length >= 7) seenPhones.add(phoneKey);
    if (emailKey) seenEmails.add(emailKey);

    const match = (phoneKey.length >= 7 && byPhone.get(phoneKey)) || (emailKey && byEmail.get(emailKey)) || null;
    if (match) {
      plan.existing++;
      const patch = updates.get(match.id) ?? { id: match.id };
      if (phone && !match.phone && !patch.phone) patch.phone = phone;
      if (email && !match.email && !patch.email) patch.email = email;
      if (notes && !match.notes && !patch.notes) patch.notes = notes;
      updates.set(match.id, patch);
      return;
    }
    plan.creates.push({ name: name || phone || email || '', phone, email, notes, source });
  });

  plan.updates = [...updates.values()].filter((u) => u.phone || u.email || u.notes);
  return plan;
}

function clean(value: string | undefined, max: number): string | undefined {
  const text = value?.replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, max) : undefined;
}

/** For a file without headers: the field each column most likely holds. */
export function guessCsvColumnsFromData(rows: string[][]): CrmImportField[] {
  const width = Math.max(0, ...rows.map((r) => r.length));
  const sample = rows.slice(0, 20);
  const used = new Set<CrmImportField>();
  const fields: CrmImportField[] = [];
  for (let col = 0; col < width; col++) {
    const values = sample.map((r) => r[col] ?? '').filter(Boolean);
    const share = (test: (v: string) => boolean) => (values.length ? values.filter(test).length / values.length : 0);
    let field: CrmImportField = 'skip';
    if (!used.has('email') && share(looksLikeEmail) >= 0.5) field = 'email';
    else if (!used.has('phone') && share((v) => normalizePhone(v).length >= 9 && !/[a-zא-ת]/i.test(v)) >= 0.5) field = 'phone';
    else if (!used.has('name') && share((v) => /[a-zא-ת]/i.test(v) && v.length <= 60) >= 0.5) field = 'name';
    if (field !== 'skip') used.add(field);
    fields.push(field);
  }
  return fields;
}
