import { SITE_CRAWL_LIMITS, type SiteCrawlMode, type SitePageFailure } from '@kodem/contracts';

export type CrawlOutcome = 'publish' | 'await_approval' | 'fail';

/** Definite answers about a page, not failures to read it. */
const NOT_COUNTED = new Set<SitePageFailure['reason']>(['not_found', 'robots_disallowed']);

export function decideOutcome(input: {
  mode: SiteCrawlMode;
  succeeded: number;
  failures: SitePageFailure[];
  /** Pages verified as gone from the site. */
  gone: number;
  hasActivePages: boolean;
}): CrawlOutcome {
  if (input.succeeded === 0) {
    // In replace mode this would turn off every other page.
    return input.mode === 'merge' && input.gone > 0 && input.failures.length === 0 ? 'publish' : 'fail';
  }
  if (input.mode === 'merge' || !input.hasActivePages) return 'publish';
  const failed = input.failures.filter((failure) => !NOT_COUNTED.has(failure.reason)).length;
  const rate = input.succeeded / (input.succeeded + failed);
  return rate >= SITE_CRAWL_LIMITS.successThreshold ? 'publish' : 'await_approval';
}
