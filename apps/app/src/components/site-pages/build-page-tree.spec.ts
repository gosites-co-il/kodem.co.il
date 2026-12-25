/** @jest-environment node */
import type { SiteCrawlView, SitePageView, SiteSourceView } from '@kodem/contracts';
import { buildPageTree, externalPageNodes, filterTree, sourceTreePages, type TreeNode, type TreePage } from './build-page-tree';

const HOME = 'https://site.co.il/';
const page = (path: string, title: string | null = null): TreePage => ({ key: HOME + path, url: HOME + path, title });
const shape = (nodes: TreeNode[]): unknown[] => nodes.map((node) => (node.children.length ? [node.label, shape(node.children)] : node.label));

describe('buildPageTree', () => {
  it('groups pages under a folder that has no page', () => {
    const [blog] = buildPageTree([page('blog/a'), page('blog/b')]);
    expect(blog).toMatchObject({ label: 'blog', path: '/blog', page: null, pageCount: 2 });
    expect(shape(blog.children)).toEqual(['a', 'b']);
  });

  it('joins a chain of empty folders into one', () => {
    const [node, ...rest] = buildPageTree([page('he/products/x'), page('he/products/y')]);
    expect(rest).toEqual([]);
    expect(node).toMatchObject({ path: '/he/products', label: 'he/products', pageCount: 2 });
  });

  it('keeps a folder that has its own page', () => {
    const [he] = buildPageTree([page('he', 'עברית'), page('he/products/x'), page('he/products/y')]);
    expect(he).toMatchObject({ label: 'עברית', path: '/he', pageCount: 2 });
    expect(he.children[0]).toMatchObject({ path: '/he/products', page: null });
  });

  it('shows Hebrew addresses in Hebrew, and broken ones as they are', () => {
    expect(shape(buildPageTree([page('%D7%A9%D7%99%D7%A8%D7%95%D7%AA')]))).toEqual(['שירות']);
    expect(shape(buildPageTree([page('%E0%A4%A')]))).toEqual(['%E0%A4%A']);
  });

  it('puts the home page first and leaves a flat site flat', () => {
    expect(shape(buildPageTree([page('about'), page('', 'בית'), page('contact')]))).toEqual(['בית', 'about', 'contact']);
  });

  it('keeps pages that differ only in their query or host', () => {
    const www = { key: 'w', url: 'https://www.site.co.il/a', title: null };
    const nodes = buildPageTree([page('a'), page('p?id=1'), page('p?id=2'), www]);
    expect(nodes.map((node) => node.page?.url).sort()).toEqual([page('a').url, page('p?id=1').url, page('p?id=2').url, www.url].sort());
    expect(new Set(nodes.map((node) => node.key)).size).toBe(4);
  });

  it('marks a branch with a change inside', () => {
    const [blog, about] = buildPageTree([{ ...page('blog/a'), state: 'failed' }, { ...page('info'), state: 'active' }]);
    expect([blog.hasIssue, about.hasIssue]).toEqual([true, false]);
  });

  it('builds 5,000 pages quickly', () => {
    const pages = Array.from({ length: 5000 }, (_, i) => page(`c${i % 50}/s${i % 500}/p${i}`));
    // The best of a few runs, so that a busy machine does not fail the test.
    const times = Array.from({ length: 5 }, () => {
      const start = performance.now();
      expect(buildPageTree(pages)).toHaveLength(50);
      return performance.now() - start;
    });
    expect(Math.min(...times)).toBeLessThan(200);
  });
});

describe('filterTree', () => {
  it('keeps the matches and their parents only', () => {
    const tree = buildPageTree([page('blog', 'בלוג'), page('blog/a', 'אחד'), page('blog/b', 'שתיים'), page('about', 'אודות')]);
    const found = filterTree(tree, (item) => item.title === 'אחד');
    expect(shape(found)).toEqual([['בלוג', ['אחד']]]);
    expect(found[0].pageCount).toBe(1);
  });
});

describe('sourceTreePages', () => {
  const stored = (path: string, more: Partial<SitePageView> = {}): SitePageView => ({
    id: `id-${path}`, sourceId: 's', url: HOME + path, title: null, status: 'active', change: 'unchanged',
    fetchedAt: '2026-12-01T00:00:00Z', contentLength: 1, language: 'he', ...more,
  });
  const crawl = (status: SiteCrawlView['status']) =>
    ({ status, failures: [{ url: `${HOME}b`, reason: 'timeout' }, { url: `${HOME}n`, reason: 'empty' }] }) as SiteCrawlView;
  const source = (latest: SiteCrawlView | null) => ({ id: 's', kind: 'website', crawl: latest }) as SiteSourceView;
  const pages = [stored('a', { change: 'changed' }), stored('b'), stored('c', { status: 'absent' }), stored('d', { change: 'new' }), stored('x', { sourceId: 'other' })];
  const states = (latest: SiteCrawlView | null) =>
    Object.fromEntries(sourceTreePages(source(latest), pages).map((item) => [item.url.replace(HOME, ''), item.state]));

  it('gives each page its state, with the failures of the last crawl', () => {
    expect(states(crawl('done'))).toEqual({ a: 'changed', b: 'failed', c: 'absent', d: 'new', n: 'failed' });
    const failed = sourceTreePages(source(crawl('done')), pages).filter((item) => item.failure);
    expect(failed.map((item) => [item.pageId, item.failure])).toEqual([['id-b', 'timeout'], [undefined, 'empty']]);
  });

  it('ignores the failures of a canceled or running crawl', () => {
    expect(states(crawl('canceled'))).toEqual({ a: 'changed', b: 'active', c: 'absent', d: 'new' });
    expect(states(crawl('running'))).toEqual({ a: 'changed', b: 'active', c: 'absent', d: 'new' });
  });
});

it('lists external pages by full address', () => {
  expect(externalPageNodes([{ key: 'k', url: 'https://landing.co.il/a', title: null }])).toMatchObject([
    { label: 'landing.co.il/a', path: 'landing.co.il/a', children: [], pageCount: 0 },
  ]);
});
