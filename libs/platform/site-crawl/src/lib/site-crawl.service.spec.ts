import type { SiteSourceView, UserId, WorkspaceId } from '@kodem/contracts';
import type { SiteCrawlRepository } from '@kodem/database';
import {
  InvalidSiteUrlError,
  SiteCrawlModeNotAllowedError,
  SiteRightsNotConfirmedError,
  TooManyPagesError,
} from './errors';
import { SiteCrawlService } from './site-crawl.service';
import type { DiscoveryResult } from './site-discovery';

const WS = 'ws_1' as WorkspaceId;
const USER = 'usr_1' as UserId;
const HOME = 'https://site.co.il/';
const since = new Date('2026-12-01');

function setup(options: { planId?: string; kind?: 'website' | 'external_page'; excluded?: string[]; found?: DiscoveryResult } = {}) {
  const source: SiteSourceView = {
    id: 'src', kind: options.kind ?? 'website', baseUrl: options.kind === 'external_page' ? `${HOME}landing` : HOME,
    host: 'site.co.il', lastCrawledAt: null, every: 'off', nextCrawlAt: null, crawl: null,
  };
  const createCrawl = jest.fn(async (input: Parameters<SiteCrawlRepository['createCrawl']>[0]) => ({ id: 'c', ...input }));
  const upsertSource = jest.fn(async (input: Parameters<SiteCrawlRepository['upsertSource']>[0]) => ({ ...source, ...input }));
  const setSchedule = jest.fn(async () => undefined);
  const deleteSource = jest.fn(async () => undefined);
  const repo = {
    createCrawl, upsertSource,
    getSource: async () => source,
    excludedUrls: async () => options.excluded ?? [],
    listPages: async () => ({ sources: [source], pages: [] }),
    pagesUsed: async () => 7,
    setSchedule, deleteSource,
  } as unknown as SiteCrawlRepository;
  const service = new SiteCrawlService({
    repo,
    entitlements: {
      resolve: async () => ({ planId: options.planId ?? 'starter' }),
      getLimit: async (_ws, metric) => (metric === 'site_pages' ? 200 : null),
    },
    usage: { period: async () => ({ start: since, end: new Date() }) },
    discover: async () => options.found ?? { urls: [], complete: true },
  });
  const start = (urls: string[], mode: 'replace' | 'merge' = 'replace') =>
    service.start(WS, USER, { sourceId: 'src', urls, mode, idempotencyKey: 'key' });
  return { service, start, createCrawl, upsertSource, setSchedule, deleteSource };
}
const pages = (count: number) => Array.from({ length: count }, (_, i) => `${HOME}p${i}`);

describe('SiteCrawlService.deleteSource', () => {
  it('removes the source from its own workspace', async () => {
    const { service, deleteSource } = setup();
    await service.deleteSource(WS, 'src');
    expect(deleteSource).toHaveBeenCalledWith(WS, 'src');
  });
});

describe('SiteCrawlService.start', () => {
  it('allows merge on paid plans only', async () => {
    await expect(setup({ planId: 'free' }).start(pages(1), 'merge')).rejects.toBeInstanceOf(SiteCrawlModeNotAllowedError);
    await expect(setup({ planId: 'starter' }).start(pages(1), 'merge')).resolves.toBeDefined();
  });

  it('reads only the site it was given', async () => {
    const { start, createCrawl } = setup();
    await expect(start(['https://other.com/a'])).rejects.toBeInstanceOf(InvalidSiteUrlError);
    await expect(start(['nope'])).rejects.toBeInstanceOf(InvalidSiteUrlError);
    await expect(start([])).rejects.toBeInstanceOf(InvalidSiteUrlError);
    expect(createCrawl).not.toHaveBeenCalled();
    await expect(setup({ kind: 'external_page' }).start([`${HOME}other`])).rejects.toBeInstanceOf(InvalidSiteUrlError);
    await expect(setup({ kind: 'external_page' }).start([`${HOME}landing`])).resolves.toBeDefined();
  });

  it('counts one page once, against the quota of this period', async () => {
    const { start, createCrawl } = setup();
    await start([`${HOME}a`, `${HOME}a/#x`, 'https://www.site.co.il/b']);
    expect(createCrawl).toHaveBeenCalledWith({
      workspaceId: WS, sourceId: 'src', requestedBy: USER, mode: 'replace', idempotencyKey: 'key', scanners: 2,
      urls: [`${HOME}a`, 'https://www.site.co.il/b'], quota: { limit: 200, since },
    });
  });

  it('limits the pages of one crawl by plan', async () => {
    const free = setup({ planId: 'free' });
    await expect(free.start(pages(31))).rejects.toMatchObject({ constructor: TooManyPagesError, max: 30 });
    await expect(setup().start(pages(31))).resolves.toBeDefined();
  });
});

describe('SiteCrawlService sources', () => {
  it('stops discovery before the web app gives up on the request, after 30 seconds', async () => {
    const timeout = jest.spyOn(AbortSignal, 'timeout');
    await setup().service.discover(WS, 'site.co.il');
    expect(timeout.mock.calls[0][0]).toBeLessThanOrEqual(25_000);
    timeout.mockRestore();
  });

  it('discovers from the home page and marks deleted pages', async () => {
    const found = { urls: [{ url: HOME, title: 'בית' }, { url: `${HOME}services` }, { url: `${HOME}blog/1` }], complete: true };
    const { service, upsertSource } = setup({ found, excluded: [`${HOME}services`] });
    const view = await service.discover(WS, 'site.co.il/some/page?x=1');
    expect(upsertSource).toHaveBeenCalledWith({ workspaceId: WS, kind: 'website', baseUrl: HOME, host: 'site.co.il' });
    expect(view.complete).toBe(true);
    expect(view.pages).toEqual([
      { url: HOME, title: 'בית', suggested: true, deleted: false },
      { url: `${HOME}services`, suggested: false, deleted: true },
      { url: `${HOME}blog/1`, suggested: false, deleted: false },
    ]);
  });

  it.each(['', 'localhost', 'https://10.0.0.1/', 'ftp://site.co.il', 'https://a.internal/'])('refuses the address %j', async (url) => {
    await expect(setup().service.discover(WS, url)).rejects.toBeInstanceOf(InvalidSiteUrlError);
  });

  it('adds an external page only with the owner\'s confirmation', async () => {
    const { service, upsertSource } = setup();
    const url = 'https://landing.co.il/a/';
    await expect(service.addExternal(WS, { url, rightsConfirmed: false })).rejects.toBeInstanceOf(SiteRightsNotConfirmedError);
    expect(upsertSource).not.toHaveBeenCalled();
    await service.addExternal(WS, { url, rightsConfirmed: true });
    expect(upsertSource).toHaveBeenCalledWith({
      workspaceId: WS, kind: 'external_page', baseUrl: 'https://landing.co.il/a', host: 'landing.co.il',
    });
  });

  it('sets a schedule on paid plans, and lets everyone turn it off', async () => {
    const paid = setup();
    await paid.service.setSchedule(WS, 'src', 'weekly');
    expect(paid.setSchedule).toHaveBeenCalledWith(WS, 'src', 'weekly', expect.any(Date));
    const free = setup({ planId: 'free' });
    await expect(free.service.setSchedule(WS, 'src', 'weekly')).rejects.toBeInstanceOf(SiteCrawlModeNotAllowedError);
    await free.service.setSchedule(WS, 'src', 'off');
    expect(free.setSchedule).toHaveBeenCalledWith(WS, 'src', 'off', null);
  });

  it('tells the screen what the plan allows', async () => {
    expect(await setup({ planId: 'free' }).service.pages(WS)).toMatchObject({
      quota: { limit: 200, used: 7 }, canMerge: false, maxPagesPerCrawl: 30,
    });
  });
});
