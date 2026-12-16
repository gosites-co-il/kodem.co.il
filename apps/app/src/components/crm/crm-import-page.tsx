'use client';

import { ChangeEvent, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { FileUp } from 'lucide-react';
import {
  CRM_IMPORT_CHUNK_SIZE,
  CRM_IMPORT_MAX_ROWS,
  CRM_IMPORT_SKIP_LABELS,
  csvHasHeader,
  detectCsvColumns,
  guessCsvColumnsFromData,
  mapCsvRows,
  parseCsv,
  type CrmImportField,
  type CrmImportKind,
  type CrmImportResult,
} from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@kodem/design-system/components/ui/card';
import { Progress } from '@kodem/design-system/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@kodem/design-system/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@kodem/design-system/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@kodem/design-system/components/ui/toggle-group';
import { api, isApiError } from '../../lib/api';
import { CrmShell } from './crm-shell';

const FIELD_LABELS: Record<CrmImportField, string> = {
  name: 'שם',
  phone: 'טלפון',
  email: 'אימייל',
  notes: 'הערות',
  source: 'מקור',
  skip: 'לא לייבא',
};

interface ParsedFile {
  fileName: string;
  headers: string[];
  rows: string[][];
  hasHeader: boolean;
}

/** UTF-8 first; Excel's Hebrew CSV is often windows-1255. */
function decodeCsv(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1255').decode(buffer);
  }
}

export function CrmImportPage() {
  const [kind, setKind] = useState<CrmImportKind>('leads');
  const [file, setFile] = useState<ParsedFile | null>(null);
  const [columns, setColumns] = useState<CrmImportField[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<CrmImportResult | null>(null);

  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get('kind');
    if (param === 'contacts' || param === 'leads') setKind(param);
  }, []);

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (!picked) return;
    setError(null);
    setResult(null);
    if (picked.size > 10 * 1024 * 1024) {
      setError('הקובץ גדול מ-10MB. פצלו אותו לכמה קבצים.');
      return;
    }
    const rows = parseCsv(decodeCsv(await picked.arrayBuffer()));
    if (rows.length === 0) {
      setError('לא נמצאו שורות בקובץ. ודאו שזה קובץ CSV.');
      return;
    }
    const hasHeader = csvHasHeader(rows[0]);
    const data = hasHeader ? rows.slice(1) : rows;
    if (data.length === 0) {
      setError('בקובץ יש רק שורת כותרות.');
      return;
    }
    if (data.length > CRM_IMPORT_MAX_ROWS) {
      setError(`בקובץ ${data.length.toLocaleString('he-IL')} שורות. אפשר לייבא עד ${CRM_IMPORT_MAX_ROWS.toLocaleString('he-IL')} בכל פעם.`);
      return;
    }
    const width = Math.max(...rows.map((r) => r.length));
    const headers = hasHeader
      ? Array.from({ length: width }, (_, i) => rows[0][i] || `עמודה ${i + 1}`)
      : Array.from({ length: width }, (_, i) => `עמודה ${i + 1}`);
    setFile({ fileName: picked.name, headers, rows: data, hasHeader });
    const detected = hasHeader ? detectCsvColumns(headers) : guessCsvColumnsFromData(data);
    setColumns(detected.some((f) => f !== 'skip') ? detected : guessCsvColumnsFromData(data));
  }

  const mapped = useMemo(() => (file ? mapCsvRows(file.rows, columns) : []), [file, columns]);
  const canImport = columns.some((f) => f === 'name' || f === 'phone' || f === 'email');

  async function runImport() {
    if (!file || !canImport) return;
    setError(null);
    setProgress(0);
    const total: CrmImportResult = { created: 0, existing: 0, updated: 0, skipped: 0, skippedRows: [] };
    const offset = file.hasHeader ? 2 : 1;
    try {
      for (let start = 0; start < mapped.length; start += CRM_IMPORT_CHUNK_SIZE) {
        const res = await api.importCrmRows({
          kind,
          rows: mapped.slice(start, start + CRM_IMPORT_CHUNK_SIZE),
          firstRow: start + offset,
        });
        total.created += res.created;
        total.existing += res.existing;
        total.updated += res.updated;
        total.skipped += res.skipped;
        total.skippedRows = [...total.skippedRows, ...res.skippedRows].slice(0, 50);
        setProgress(Math.min(100, Math.round(((start + CRM_IMPORT_CHUNK_SIZE) / mapped.length) * 100)));
      }
      setResult(total);
      setFile(null);
    } catch (err) {
      setError(
        `${isApiError(err) ? err.message : 'הייבוא נעצר'}. ${
          total.created ? `${total.created} רשומות כבר נוצרו; אפשר להריץ שוב, כפילויות לא ייווצרו.` : ''
        }`,
      );
    } finally {
      setProgress(null);
    }
  }

  const target = kind === 'leads' ? 'לידים' : 'אנשי קשר';
  const listHref = kind === 'leads' ? '/crm/leads' : '/crm/contacts';

  return (
    <CrmShell title="ייבוא מקובץ" description="העלו קובץ CSV מאקסל, מגוגל שיטס או ממערכת אחרת">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">1. מה מייבאים?</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <ToggleGroup
            type="single"
            variant="outline"
            value={kind}
            onValueChange={(v) => (v === 'leads' || v === 'contacts' ? setKind(v) : undefined)}
            className="justify-start"
            aria-label="סוג הייבוא"
            disabled={progress !== null}
          >
            <ToggleGroupItem value="leads">לידים</ToggleGroupItem>
            <ToggleGroupItem value="contacts">אנשי קשר</ToggleGroupItem>
          </ToggleGroup>
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild variant={file ? 'outline' : 'default'} disabled={progress !== null}>
              <label className="cursor-pointer">
                <FileUp className="size-4" />
                {file ? 'בחירת קובץ אחר' : 'בחירת קובץ CSV'}
                <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void onFile(e)} />
              </label>
            </Button>
            {file ? (
              <span className="text-sm text-muted-foreground">
                {file.fileName} · {file.rows.length.toLocaleString('he-IL')} שורות
              </span>
            ) : (
              <span className="text-sm text-muted-foreground">
                עד {CRM_IMPORT_MAX_ROWS.toLocaleString('he-IL')} שורות. מאקסל: קובץ ← שמירה בשם ← CSV.
              </span>
            )}
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {file ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">2. התאמת עמודות</CardTitle>
            <p className="text-sm text-muted-foreground">
              זיהינו את העמודות אוטומטית. בדקו ותקנו אם צריך. רשומה עם טלפון או אימייל שכבר קיימים לא תיווצר
              שוב; נשלים בה רק פרטים חסרים.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="overflow-x-auto rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    {file.headers.map((header, index) => (
                      <TableHead key={index} className="min-w-36 align-top">
                        <div className="space-y-2 py-2">
                          <span className="block truncate text-xs text-muted-foreground" title={header}>
                            {header}
                          </span>
                          <Select
                            value={columns[index] ?? 'skip'}
                            onValueChange={(value) =>
                              setColumns((current) => {
                                const next = [...current];
                                next[index] = value as CrmImportField;
                                return next;
                              })
                            }
                          >
                            <SelectTrigger aria-label={`שדה עבור ${header}`} className="h-8">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {(Object.keys(FIELD_LABELS) as CrmImportField[])
                                .filter((f) => kind === 'leads' || f !== 'source')
                                .map((f) => (
                                  <SelectItem key={f} value={f}>
                                    {FIELD_LABELS[f]}
                                  </SelectItem>
                                ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {file.rows.slice(0, 5).map((row, r) => (
                    <TableRow key={r}>
                      {file.headers.map((_, c) => (
                        <TableCell
                          key={c}
                          className={`max-w-48 truncate ${columns[c] === 'skip' ? 'text-muted-foreground/60' : ''}`}
                        >
                          {row[c] ?? ''}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {file.rows.length > 5 ? (
              <p className="text-xs text-muted-foreground">מוצגות 5 השורות הראשונות.</p>
            ) : null}
            {!canImport ? (
              <p className="text-sm text-destructive">בחרו לפחות עמודה אחת של שם, טלפון או אימייל.</p>
            ) : null}
            {progress !== null ? (
              <div className="space-y-1" aria-live="polite">
                <Progress value={progress} />
                <p className="text-xs text-muted-foreground">מייבא… {progress}%</p>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button disabled={!canImport || progress !== null} onClick={() => void runImport()}>
                ייבוא {file.rows.length.toLocaleString('he-IL')} שורות כ{target}
              </Button>
              <Button variant="ghost" disabled={progress !== null} onClick={() => setFile(null)}>
                ביטול
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {result ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">הייבוא הסתיים</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label={`${target} חדשים`} value={result.created} />
              <Stat label="כבר היו קיימים" value={result.existing} />
              <Stat label="הושלמו בהם פרטים" value={result.updated} />
              <Stat label="דולגו" value={result.skipped} />
            </dl>
            {result.skippedRows.length ? (
              <details className="rounded-md border border-border p-3 text-sm">
                <summary className="cursor-pointer font-medium">שורות שדולגו ולמה</summary>
                <ul className="mt-2 space-y-1 text-muted-foreground">
                  {result.skippedRows.map((s) => (
                    <li key={s.row}>
                      שורה {s.row}: {CRM_IMPORT_SKIP_LABELS[s.reason]}
                    </li>
                  ))}
                  {result.skipped > result.skippedRows.length ? (
                    <li>ועוד {result.skipped - result.skippedRows.length}.</li>
                  ) : null}
                </ul>
              </details>
            ) : null}
            <Button asChild>
              <Link href={listHref}>מעבר ל{target}</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </CrmShell>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums">{value.toLocaleString('he-IL')}</dd>
    </div>
  );
}
