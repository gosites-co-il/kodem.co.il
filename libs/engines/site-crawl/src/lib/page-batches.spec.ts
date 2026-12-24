import type { AnalysisPage } from '@kodem/contracts';
import { batchPages } from './page-batches';

const page = (path: string, length: number): AnalysisPage => ({
  url: `https://site.co.il/${path}`, title: path, text: 'א'.repeat(length), structuredData: [],
});
const paths = (batches: AnalysisPage[][]) => batches.map((batch) => batch.map((item) => item.title));

describe('batchPages', () => {
  it('reads business pages first, and fills each batch up to its size', () => {
    const { batches, skipped } = batchPages([page('blog/1', 60), page('services', 50), page('contact', 50)], { maxBatches: 5, maxChars: 100 });
    expect(paths(batches)).toEqual([['services', 'contact'], ['blog/1']]);
    expect(skipped).toBe(0);
  });

  it('cuts a page that is longer than a batch', () => {
    const { batches, skipped } = batchPages([page('services', 500)], { maxBatches: 1, maxChars: 100 });
    expect(batches[0][0].text).toHaveLength(100);
    expect(skipped).toBe(0);
  });

  it('says how many pages did not fit', () => {
    const { batches, skipped } = batchPages([page('blog/1', 80), page('blog/2', 80), page('blog/3', 80)], { maxBatches: 2, maxChars: 100 });
    expect(batches).toHaveLength(2);
    expect(skipped).toBe(1);
  });
});
