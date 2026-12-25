import type { PublishState } from '@kodem/contracts';
import { mergeCanonicalDuplicates, planPublish } from './publish-plan';

const row = (id: string, path: string, contentHash: string) => ({ id, url: `https://s.co.il/${path}`, contentHash });
const state = (patch: Partial<PublishState>): PublishState => ({
  mode: 'replace', active: [], staged: [], failures: [], goneUrls: [], excludedUrls: [], ...patch,
});

describe('planPublish', () => {
  it('replaces: new and changed pages go live, pages left out step down', () => {
    const plan = planPublish(state({
      active: [row('a1', 'a', '1'), row('b1', 'b', '1')],
      staged: [row('a2', 'a', '2'), row('c1', 'c', '1')],
    }));
    expect(plan).toEqual({
      activate: [{ id: 'a2', change: 'changed' }, { id: 'c1', change: 'new' }],
      keep: [], supersede: ['a1', 'b1'], absent: [], discard: [],
      counts: { added: 1, changed: 1, unchanged: 0, absent: 0 },
    });
  });

  it.each(['replace', 'merge'] as const)('keeps the version of an unchanged page (%s)', (mode) => {
    const plan = planPublish(state({ mode, active: [row('a1', 'a', '1')], staged: [row('a2', 'a', '1')] }));
    expect(plan).toMatchObject({ activate: [], keep: ['a1'], supersede: [], discard: ['a2'], counts: { unchanged: 1 } });
  });

  it('replaces: a chosen page that failed stays live', () => {
    const plan = planPublish(state({
      active: [row('a1', 'a', '1')], failures: [{ url: 'https://s.co.il/a', reason: 'timeout' }],
    }));
    expect(plan.supersede).toEqual([]);
  });

  it('merges: pages outside the crawl are untouched', () => {
    const plan = planPublish(state({
      mode: 'merge', active: [row('a1', 'a', '1'), row('b1', 'b', '1')], staged: [row('a2', 'a', '2')],
    }));
    expect(plan).toMatchObject({ activate: [{ id: 'a2', change: 'changed' }], supersede: ['a1'], absent: [] });
  });

  it.each(['replace', 'merge'] as const)('marks a verified missing page absent, not superseded (%s)', (mode) => {
    const plan = planPublish(state({ mode, active: [row('a1', 'a', '1')], goneUrls: ['https://s.co.il/a'] }));
    expect(plan).toMatchObject({ absent: ['a1'], supersede: [], counts: { absent: 1 } });
  });

  it('never brings back a page the owner deleted', () => {
    const plan = planPublish(state({ staged: [row('a1', 'a', '1')], excludedUrls: ['https://s.co.il/a'] }));
    expect(plan).toMatchObject({ activate: [], discard: ['a1'], counts: { added: 0 } });
  });
});

describe('mergeCanonicalDuplicates', () => {
  const p = (url: string, canonicalUrl: string | null, contentHash: string) => ({ url, canonicalUrl, contentHash });
  it('joins the same content under one canonical, preferring the canonical address', () => {
    const pages = [p('/a?x=1', '/a', '1'), p('/a', '/a', '1'), p('/b?x=1', '/b', '1'), p('/b?x=2', '/b', '1')];
    expect(mergeCanonicalDuplicates(pages).map((page) => page.url)).toEqual(['/a', '/b?x=1']);
  });
  it('keeps different content that shares a canonical, and pages without one', () => {
    const pages = [p('/a', '/', '1'), p('/b', '/', '2'), p('/c', null, '1'), p('/d', null, '1')];
    expect(mergeCanonicalDuplicates(pages)).toEqual(pages);
  });
});
