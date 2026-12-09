import type { BusinessSearchState } from '@kodem/contracts';
import { isBusinessSearchPending } from '@kodem/contracts';

/**
 * Pasting a link while the candidate search is still open closes the search:
 * returns the search with `dismissedAt` set, or `null` when nothing changes.
 */
export function dismissPendingBusinessSearch(
  search: BusinessSearchState | undefined,
  now: Date,
): BusinessSearchState | null {
  if (!search || !isBusinessSearchPending(search)) return null;
  return { ...search, dismissedAt: now.toISOString() };
}
