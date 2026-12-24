import { parseRobots } from '@kodem/engines/site-crawl';
import { discoverPages } from './site-discovery';
import type { PageFetch, SiteFetcher } from './site-fetcher';

const HOME = 'https://site.co.il/';
const urlset = (urls: string[]) => `<urlset>${urls.map((url) => `<url><loc>${url}</loc></url>`).join('')}</urlset>`;
const index = (urls: string[]) => `<sitemapindex>${urls.map((url) => `<sitemap><loc>${url}</loc></sitemap>`).join('')}</sitemapindex>`;

function site(pages: Record<string, string>, robots = '', onFetch?: () => void) {
  const requests: string[] = [];
  const fetcher = {
    robots: async () => parseRobots(robots, 'KodemBot'),
    fetchPage: async (url: string, signal: AbortSignal): Promise<PageFetch> => {
      signal.throwIfAborted();
      requests.push(url);
      onFetch?.();
      return url in pages ? { ok: true, url, status: 200, body: pages[url] } : { ok: false, reason: 'not_found' };
    },
  } as unknown as SiteFetcher;
  return { fetcher, requests };
}
const run = (s: { fetcher: SiteFetcher }, signal = new AbortController().signal) => discoverPages(HOME, s.fetcher, signal);
const addresses = (result: { urls: { url: string }[] }) => result.urls.map((page) => page.url);

describe('discoverPages', () => {
  it('reads the sitemap that robots.txt names', async () => {
    const s = site({ [`${HOME}map.xml`]: urlset([HOME, `${HOME}a/`]) }, `Sitemap: ${HOME}map.xml`);
    expect(await run(s)).toEqual({ urls: [{ url: HOME }, { url: `${HOME}a` }], complete: true });
  });

  it('falls back to /sitemap.xml, and always offers the home page', async () => {
    const s = site({ [`${HOME}sitemap.xml`]: urlset([`${HOME}a`]) });
    expect(addresses(await run(s))).toEqual([HOME, `${HOME}a`]);
  });

  it('drops other sites, files, repeats and disallowed pages', async () => {
    const list = ['https://other.com/', `${HOME}a.pdf`, `${HOME}a`, `${HOME}a#x`, `${HOME}no/x`, 'https://www.site.co.il/b'];
    const s = site({ [`${HOME}sitemap.xml`]: urlset(list) }, 'User-agent: *\nDisallow: /no');
    expect(await run(s)).toEqual({
      urls: [{ url: HOME }, { url: `${HOME}a` }, { url: 'https://www.site.co.il/b' }],
      complete: true,
    });
  });

  it('reads 20 nested sitemaps at most, and says the list is partial', async () => {
    const children = Array.from({ length: 25 }, (_, i) => `${HOME}s${i}.xml`);
    const pages = Object.fromEntries(children.map((url, i) => [url, urlset([`${HOME}p${i}`])]));
    const s = site({ [`${HOME}sitemap.xml`]: index(children), ...pages });
    const result = await run(s);
    expect(result.urls).toHaveLength(21);
    expect(result.complete).toBe(false);
  });

  it('returns 5000 pages at most', async () => {
    const s = site({ [`${HOME}sitemap.xml`]: urlset(Array.from({ length: 6000 }, (_, i) => `${HOME}p${i}`)) });
    const result = await run(s);
    expect(result.urls).toHaveLength(5000);
    expect(result.complete).toBe(false);
  });

  it.each([
    ['fails', {}],
    ['is not a sitemap', { [`${HOME}2.xml`]: '<html></html>' }],
  ])('is partial when a nested sitemap %s', async (_name, extra) => {
    const s = site({ [`${HOME}sitemap.xml`]: index([`${HOME}1.xml`, `${HOME}2.xml`]), [`${HOME}1.xml`]: urlset([HOME]), ...extra });
    expect(await run(s)).toMatchObject({ urls: [{ url: HOME }], complete: false });
  });

  it('reads the links of the home page when there is no sitemap', async () => {
    const s = site({ [HOME]: '<title>דנה</title><nav><a href="/a">א</a><a href="https://other.com">x</a></nav>' });
    expect(await run(s)).toEqual({ urls: [{ url: HOME, title: 'דנה' }, { url: `${HOME}a` }], complete: false });
  });

  it('finds nothing at a site that blocks it', async () => {
    const fetcher = { robots: async () => ({ blocked: 'forbidden' }) } as unknown as SiteFetcher;
    expect(await run({ fetcher })).toEqual({ urls: [], complete: false });
  });

  it('returns what it has when time is up', async () => {
    const stop = new AbortController();
    let count = 0;
    const s = site(
      { [`${HOME}sitemap.xml`]: index([`${HOME}1.xml`, `${HOME}2.xml`]), [`${HOME}1.xml`]: urlset([`${HOME}a`]) },
      '',
      () => (count += 1) === 2 && stop.abort(),
    );
    expect(await run(s, stop.signal)).toEqual({ urls: [{ url: HOME }, { url: `${HOME}a` }], complete: false });
  });
});
