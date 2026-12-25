import type { PublishPlan, PublishState } from '@kodem/contracts';

export function planPublish(state: PublishState): PublishPlan {
  const excluded = new Set(state.excludedUrls);
  const gone = new Set(state.goneUrls);
  const failed = new Set(state.failures.map((failure) => failure.url));
  const staged = new Map(state.staged.map((page) => [page.url, page]));
  const activeUrls = new Set(state.active.map((page) => page.url));

  const plan: PublishPlan = {
    activate: [],
    keep: [],
    supersede: [],
    absent: [],
    discard: [],
    counts: { added: 0, changed: 0, unchanged: 0, absent: 0 },
  };

  for (const page of state.active) {
    const next = staged.get(page.url);
    if (next && !excluded.has(page.url)) {
      if (next.contentHash === page.contentHash) {
        plan.keep.push(page.id);
        plan.discard.push(next.id);
      } else {
        plan.supersede.push(page.id);
        plan.activate.push({ id: next.id, change: 'changed' });
      }
    } else if (gone.has(page.url)) {
      plan.absent.push(page.id);
    } else if (state.mode === 'replace' && !failed.has(page.url)) {
      plan.supersede.push(page.id);
    }
  }

  for (const page of state.staged) {
    if (excluded.has(page.url)) plan.discard.push(page.id);
    else if (!activeUrls.has(page.url)) plan.activate.push({ id: page.id, change: 'new' });
  }

  plan.counts = {
    added: plan.activate.filter((page) => page.change === 'new').length,
    changed: plan.activate.filter((page) => page.change === 'changed').length,
    unchanged: plan.keep.length,
    absent: plan.absent.length,
  };
  return plan;
}

/**
 * Joins addresses that name one canonical page and have the same content.
 * A shared canonical alone is not enough: some sites point every page at home.
 */
export function mergeCanonicalDuplicates<
  T extends { url: string; canonicalUrl: string | null; contentHash: string },
>(pages: T[]): T[] {
  const kept = new Map<string, T>();
  for (const page of pages) {
    const key = page.canonicalUrl ? `${page.contentHash} ${page.canonicalUrl}` : `url ${page.url}`;
    const existing = kept.get(key);
    if (!existing || (page.url === page.canonicalUrl && existing.url !== page.canonicalUrl)) kept.set(key, page);
  }
  return [...kept.values()];
}
