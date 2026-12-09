import type { BusinessSearchState } from '@kodem/contracts';
import { isBusinessSearchPending } from '@kodem/contracts';
import { dismissPendingBusinessSearch } from './search-dismissal';

const NOW = new Date('2026-12-09T10:00:00.000Z');

function search(overrides: Partial<BusinessSearchState> = {}): BusinessSearchState {
  return {
    status: 'done',
    query: 'קפה לנדוור',
    candidates: [],
    attempts: 1,
    startedAt: '2026-12-09T09:59:00.000Z',
    ...overrides,
  };
}

describe('isBusinessSearchPending', () => {
  it('is false without a search', () => {
    expect(isBusinessSearchPending(undefined)).toBe(false);
  });

  it('is true while nothing is selected or dismissed', () => {
    expect(isBusinessSearchPending(search())).toBe(true);
    expect(isBusinessSearchPending(search({ status: 'running' }))).toBe(true);
    expect(isBusinessSearchPending(search({ status: 'failed' }))).toBe(true);
  });

  it('is false once a candidate is selected', () => {
    expect(isBusinessSearchPending(search({ selectedCandidateId: 'c1' }))).toBe(false);
  });

  it('is false once dismissed', () => {
    expect(isBusinessSearchPending(search({ dismissedAt: NOW.toISOString() }))).toBe(false);
  });
});

describe('dismissPendingBusinessSearch', () => {
  it('sets dismissedAt on a pending search', () => {
    const next = dismissPendingBusinessSearch(search(), NOW);
    expect(next?.dismissedAt).toBe(NOW.toISOString());
    expect(isBusinessSearchPending(next ?? undefined)).toBe(false);
  });

  it('leaves selected, dismissed or missing searches alone', () => {
    expect(dismissPendingBusinessSearch(undefined, NOW)).toBeNull();
    expect(dismissPendingBusinessSearch(search({ selectedCandidateId: 'c1' }), NOW)).toBeNull();
    expect(
      dismissPendingBusinessSearch(search({ dismissedAt: '2026-12-09T09:00:00.000Z' }), NOW),
    ).toBeNull();
  });
});
