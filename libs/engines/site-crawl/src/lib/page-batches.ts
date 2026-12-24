import type { AnalysisPage } from '@kodem/contracts';
import { isSuggestedPage } from './page-url';

/** Business pages first; the order inside each group stays. */
export function businessPagesFirst<T extends { url: string }>(pages: T[]): T[] {
  return [...pages.filter((page) => isSuggestedPage(page.url)), ...pages.filter((page) => !isSuggestedPage(page.url))];
}

/** Groups pages for AI calls. `skipped` counts the pages that no call was left for. */
export function batchPages(
  pages: AnalysisPage[],
  { maxBatches, maxChars }: { maxBatches: number; maxChars: number },
): { batches: AnalysisPage[][]; skipped: number } {
  const batches: AnalysisPage[][] = [];
  let free = 0;
  let skipped = 0;
  for (const page of businessPagesFirst(pages)) {
    const text = page.text.slice(0, maxChars);
    if (text.length > free) {
      if (batches.length >= maxBatches) {
        skipped += 1;
        continue;
      }
      batches.push([]);
      free = maxChars;
    }
    batches[batches.length - 1].push({ ...page, text });
    free -= text.length;
  }
  return { batches, skipped };
}
