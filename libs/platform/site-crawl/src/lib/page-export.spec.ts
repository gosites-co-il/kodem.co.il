import type { ExportPage } from '@kodem/contracts';
import { exportFolder, indexFile, pageFile } from './page-export';

const FOLDER = 'sites/ws_1/src_1/';
const page = (url: string, extra: Partial<ExportPage> = {}): ExportPage => ({
  id: 'p', url, title: 'כותרת', text: 'שורה\nועוד שורה', language: 'he', fetchedAt: '2026-12-24T10:00:00.000Z', ...extra,
});

describe('page export', () => {
  it('names a file after its address', () => {
    expect(pageFile(FOLDER, page('https://s.co.il/services/Hair-Cut')).path).toMatch(/^sites\/ws_1\/src_1\/services-hair-cut-[0-9a-f]{12}\.md$/);
    expect(pageFile(FOLDER, page('https://s.co.il/')).path).toMatch(/\/home-[0-9a-f]{12}\.md$/);
  });

  it('gives different addresses different names', () => {
    const paths = ['a/b', 'a-b', 'a?b', 'שירות', 'מחיר'].map((path) => pageFile(FOLDER, page(`https://s.co.il/${path}`)).path);
    expect(new Set(paths).size).toBe(5);
  });

  it.each(['https://s.co.il/%2e%2e%2f%2e%2e%2fws_2/x', 'https://s.co.il/..%5C..%5Cx', 'https://s.co.il/שלום/עולם', 'https://s.co.il/%E0%A4%A', `https://s.co.il/${'a/'.repeat(500)}`])(
    'never leaves its folder: %s',
    (url) => expect(pageFile(FOLDER, page(url)).path).toMatch(/^sites\/ws_1\/src_1\/[a-z0-9-]{1,80}\.md$/),
  );

  it('refuses an id that is not a plain name', () => {
    expect(exportFolder('ws_1', 'src_1')).toBe(FOLDER);
    expect(() => exportFolder('../ws_2', 'src_1')).toThrow();
    expect(() => exportFolder('ws_1', '')).toThrow();
  });

  it('keeps the details of a page inside its header', () => {
    const title = 'א"ב\n---\nurl: https://evil.example/\u2028x';
    const { body } = pageFile(FOLDER, page('https://s.co.il/a', { title }));
    const lines = body.split(/[\n\u2028]/);
    expect(lines[0]).toBe('---');
    expect(lines.indexOf('---', 1)).toBe(5);
    const parsed = JSON.parse(lines[2].slice('title: '.length));
    expect(parsed).toBe(title);
    expect(lines.slice(1, 5).map((line) => line.split(':')[0])).toEqual(['url', 'title', 'language', 'fetchedAt']);
    expect(body.endsWith('\n\nשורה\nועוד שורה\n')).toBe(true);
  });

  it('lists the files in an index', () => {
    const first = page('https://s.co.il/a');
    const index = indexFile(FOLDER, [first], '2026-12-24T11:00:00.000Z');
    expect(index.path).toBe(`${FOLDER}index.json`);
    expect(JSON.parse(index.body)).toEqual({
      exportedAt: '2026-12-24T11:00:00.000Z',
      pages: [{ file: pageFile(FOLDER, first).path.slice(FOLDER.length), url: first.url, title: 'כותרת', language: 'he', fetchedAt: first.fetchedAt }],
    });
  });
});
