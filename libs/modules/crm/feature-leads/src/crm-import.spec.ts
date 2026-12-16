import {
  csvHasHeader,
  detectCsvColumns,
  guessCsvColumnsFromData,
  mapCsvRows,
  normalizePhone,
  parseCsv,
  planCrmImport,
  type CrmImportPlan,
  type WorkspaceId,
} from '@kodem/contracts';
import { CrmImportService, InvalidCrmImportError } from './crm-import.service';

describe('parseCsv', () => {
  it('handles BOM, quotes, commas and line breaks inside quotes, CRLF and blank lines', () => {
    const text = '\uFEFFשם,טלפון,הערות\r\n"כהן, דנה",050-1234567,"שורה 1\nשורה 2"\r\n\r\nיוסי,"0521112222","אמר ""היי"""\r\n';
    expect(parseCsv(text)).toEqual([
      ['שם', 'טלפון', 'הערות'],
      ['כהן, דנה', '050-1234567', 'שורה 1\nשורה 2'],
      ['יוסי', '0521112222', 'אמר "היי"'],
    ]);
  });

  it('detects semicolon and tab delimiters', () => {
    expect(parseCsv('name;phone\nDana;050')).toEqual([['name', 'phone'], ['Dana', '050']]);
    expect(parseCsv('name\tphone\nDana\t050')).toEqual([['name', 'phone'], ['Dana', '050']]);
  });

  it('keeps a last line without a newline and a broken trailing quote', () => {
    expect(parseCsv('a,b\n1,"2')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('columns', () => {
  it('detects Hebrew and English headers', () => {
    expect(detectCsvColumns(['שם מלא', 'נייד', 'דוא"ל', 'הערות', 'עיר'])).toEqual(['name', 'phone', 'email', 'notes', 'skip']);
    expect(detectCsvColumns(['Full Name', 'Phone Number', 'E-mail', 'Source'])).toEqual(['name', 'phone', 'email', 'source']);
  });

  it('tells headers from data and guesses columns without headers', () => {
    expect(csvHasHeader(['שם', 'טלפון'])).toBe(true);
    expect(csvHasHeader(['דנה', '0501234567'])).toBe(false);
    expect(guessCsvColumnsFromData([['0501234567', 'דנה', 'd@x.co'], ['052-1112222', 'יוסי', 'y@x.co']])).toEqual([
      'phone',
      'name',
      'email',
    ]);
  });

  it('maps rows and joins two columns of the same field', () => {
    expect(mapCsvRows([['דנה', 'כהן', '050', '']], ['name', 'name', 'phone', 'email'])).toEqual([
      { name: 'דנה כהן', phone: '050' },
    ]);
  });

  it('normalizes Israeli phones', () => {
    expect(normalizePhone('+972-50-123-4567')).toBe('0501234567');
    expect(normalizePhone('050 123 4567')).toBe('0501234567');
  });
});

describe('planCrmImport', () => {
  const existing = [
    { id: 'lead_1', phone: '+972501234567', email: null, notes: null },
    { id: 'lead_2', phone: null, email: 'Old@Example.test', notes: 'יש' },
  ];

  it('creates new rows, fills in existing ones, skips empty and repeated rows', () => {
    const plan = planCrmImport(
      [
        { name: 'חדש', phone: '0529998888' },
        { name: 'דנה', phone: '050-123-4567', email: 'dana@example.test', notes: 'לקוחה' },
        { email: 'old@example.test', notes: 'לא ידרוס' },
        { name: 'חדש שוב', phone: '052 999 8888' },
        { notes: 'רק הערה' },
        { email: 'not-an-email' },
        { phone: '0541231234' },
      ],
      existing,
      2,
    );
    expect(plan.creates).toEqual([
      { name: 'חדש', phone: '0529998888', email: undefined, notes: undefined, source: undefined },
      { name: '0541231234', phone: '0541231234', email: undefined, notes: undefined, source: undefined },
    ]);
    expect(plan.updates).toEqual([{ id: 'lead_1', email: 'dana@example.test', notes: 'לקוחה' }]);
    expect(plan.existing).toBe(2);
    expect(plan.skippedRows).toEqual([
      { row: 5, reason: 'duplicate_in_file' },
      { row: 6, reason: 'empty' },
      { row: 7, reason: 'invalid_email' },
    ]);
  });
});

describe('CrmImportService', () => {
  const ws = 'ws_1' as WorkspaceId;
  function setup() {
    const applied: { kind: string; plan: Pick<CrmImportPlan, 'creates' | 'updates'>; status: string }[] = [];
    const events: Record<string, unknown>[] = [];
    const service = new CrmImportService({
      imports: {
        existing: async () => [],
        apply: async (kind, _w, plan, status) => {
          applied.push({ kind, plan, status });
        },
      },
      settings: { find: async () => null },
      eventBus: {
        emit: async (event) => {
          events.push({ type: event.type, ...(event.payload as object) });
          return event as never;
        },
      },
    });
    return { service, applied, events };
  }

  it('imports leads into the first stage and emits one summary event', async () => {
    const t = setup();
    const res = await t.service.import(ws, { kind: 'leads', rows: [{ name: 'א', phone: '0501111111' }, { name: 'ב' }] });
    expect(res).toMatchObject({ created: 2, existing: 0, updated: 0, skipped: 0 });
    expect(t.applied[0].status).toBe('stage_new');
    expect(t.events).toEqual([{ type: 'crm.imported', kind: 'leads', created: 2, updated: 0, skipped: 0 }]);
  });

  it('rejects a bad kind, no rows and an oversized chunk', async () => {
    const t = setup();
    await expect(t.service.import(ws, { kind: 'x' as never, rows: [{ name: 'a' }] })).rejects.toBeInstanceOf(InvalidCrmImportError);
    await expect(t.service.import(ws, { kind: 'contacts', rows: [] })).rejects.toBeInstanceOf(InvalidCrmImportError);
    const big = Array.from({ length: 501 }, (_, i) => ({ name: `n${i}` }));
    await expect(t.service.import(ws, { kind: 'contacts', rows: big })).rejects.toBeInstanceOf(InvalidCrmImportError);
    expect(t.applied).toEqual([]);
  });

  it('ignores non-text values in rows', async () => {
    const t = setup();
    const res = await t.service.import(ws, { kind: 'contacts', rows: [{ name: { evil: 1 } as never, phone: 501234567 as never }] });
    expect(res.created).toBe(1);
    expect(t.applied[0].plan.creates[0]).toMatchObject({ name: '501234567', phone: '501234567' });
  });
});
