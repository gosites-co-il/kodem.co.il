import type { SiteFailureReason, SitePageFailure } from '@kodem/contracts';
import { decideOutcome } from './outcome';

const failures = (count: number, reason: SiteFailureReason = 'timeout'): SitePageFailure[] =>
  Array.from({ length: count }, (_, i) => ({ url: `https://s.co.il/${reason}${i}`, reason }));

describe('decideOutcome', () => {
  it.each([
    ['nothing succeeded', 'replace', 0, failures(3), true, 'fail'],
    ['first crawl', 'replace', 2, failures(18), false, 'publish'],
    ['merge', 'merge', 2, failures(18), true, 'publish'],
    ['replace, 10%', 'replace', 2, failures(18), true, 'await_approval'],
    ['replace, exactly 80%', 'replace', 16, failures(4), true, 'publish'],
    ['replace, 75%', 'replace', 15, failures(5), true, 'await_approval'],
    ['missing and disallowed pages do not count', 'replace', 4,
      [...failures(1), ...failures(5, 'not_found'), ...failures(5, 'robots_disallowed')], true, 'publish'],
  ] as const)('%s', (_name, mode, succeeded, failed, hasActivePages, expected) => {
    expect(decideOutcome({ mode, succeeded, failures: [...failed], hasActivePages })).toBe(expected);
  });
});
