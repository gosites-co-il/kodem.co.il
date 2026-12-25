import type { SiteCrawlEvery, WorkspaceId } from '@kodem/contracts';
import { SiteCrawlActiveError, SiteQuotaExceededError, type DueSource, type SiteCrawlRepository } from '@kodem/database';
import { SiteCrawlScheduler, firstCrawlUrls, nextCrawlAt, scheduledUrls } from './site-crawl-schedule';

const HOME = 'https://site.co.il/';
const now = new Date('2026-12-24T10:00:00Z');
const signal = new AbortController().signal;

describe('nextCrawlAt', () => {
  it.each<[SiteCrawlEvery, string, string | null]>([
    ['weekly', '2026-12-28T08:00:00Z', '2027-01-04T08:00:00.000Z'],
    ['monthly', '2027-01-15T08:00:00Z', '2027-02-15T08:00:00.000Z'],
    ['monthly', '2027-01-31T08:00:00Z', '2027-02-28T08:00:00.000Z'],
    ['monthly', '2028-01-31T08:00:00Z', '2028-02-29T08:00:00.000Z'],
    ['off', '2027-01-31T08:00:00Z', null],
  ])('%s after %s', (every, from, next) => {
    expect(nextCrawlAt(every, new Date(from))?.toISOString() ?? null).toBe(next);
  });
});

describe('scheduledUrls', () => {
  const input = { active: [`${HOME}blog/1`, `${HOME}services`], discovered: [], known: [] as string[] | null, excluded: [], remaining: 100, maxPages: 100 };

  it('takes business pages first when the quota is short', () => {
    expect(scheduledUrls({ ...input, remaining: 1 })).toEqual([`${HOME}services`]);
    expect(scheduledUrls({ ...input, maxPages: 1 })).toEqual([`${HOME}services`]);
    expect(scheduledUrls({ ...input, remaining: 0 })).toEqual([]);
  });

  it('adds new business pages only, and never one the owner deleted', () => {
    const discovered = [`${HOME}services`, `${HOME}contact`, `${HOME}blog/2`, `${HOME}about`];
    expect(scheduledUrls({ ...input, discovered, excluded: [`${HOME}about`] }).sort()).toEqual(
      [`${HOME}blog/1`, `${HOME}contact`, `${HOME}services`],
    );
  });

  it('leaves out pages the owner already saw and did not choose', () => {
    const discovered = [`${HOME}product/1`, `${HOME}product/2`];
    expect(scheduledUrls({ ...input, active: [HOME], discovered, known: [HOME, `${HOME}product/1`] }).sort()).toEqual([HOME, `${HOME}product/2`]);
    expect(scheduledUrls({ ...input, active: [HOME], discovered, known: null })).toEqual([HOME]);
  });

  it('adds 20 new pages at most in one round', () => {
    const discovered = Array.from({ length: 900 }, (_, i) => `${HOME}product/${i}`);
    expect(scheduledUrls({ ...input, active: [HOME], discovered, maxPages: 1000, remaining: 1000 })).toHaveLength(21);
  });
});

describe('firstCrawlUrls', () => {
  const discovered = [HOME, `${HOME}blog/1`, `${HOME}team`, `${HOME}services`];
  const input = { baseUrl: HOME, discovered, excluded: [] as string[], remaining: 100, maxPages: 100 };

  it('fills the plan, business pages first', () => {
    expect(firstCrawlUrls(input)).toEqual([HOME, `${HOME}services`, `${HOME}team`, `${HOME}blog/1`]);
    expect(firstCrawlUrls({ ...input, remaining: 3 })).toEqual([HOME, `${HOME}services`, `${HOME}team`]);
    expect(firstCrawlUrls({ ...input, maxPages: 1 })).toEqual([HOME]);
  });

  it('leaves out deleted pages, and tries the home page when no page was found', () => {
    expect(firstCrawlUrls({ ...input, excluded: [`${HOME}team`] })).not.toContain(`${HOME}team`);
    expect(firstCrawlUrls({ ...input, discovered: [] })).toEqual([HOME]);
    expect(firstCrawlUrls({ ...input, discovered: [], excluded: [HOME] })).toEqual([]);
  });
});

function setup(options: {
  due?: Partial<DueSource> | null; planId?: string; active?: string[]; used?: number; limit?: number | null;
  createCrawl?: () => Promise<unknown>; discover?: () => Promise<{ urls: { url: string }[]; complete: boolean }>;
} = {}) {
  const due: DueSource | null = options.due === null ? null : {
    workspaceId: 'ws' as WorkspaceId, sourceId: 'src', baseUrl: HOME, kind: 'website', every: 'monthly', due: new Date('2026-12-24T09:00:00Z'), ...options.due,
  };
  const createCrawl = jest.fn(options.createCrawl ?? (async () => ({})));
  const moveSchedule = jest.fn(async () => undefined);
  const discover = jest.fn(options.discover ?? (async () => ({ urls: [{ url: `${HOME}contact` }], complete: true })));
  const scheduler = new SiteCrawlScheduler({
    repo: {
      claimDueSource: async () => due, moveSchedule, createCrawl,
      activeUrls: async () => options.active ?? [`${HOME}services`],
      knownUrls: async () => [`${HOME}services`], excludedUrls: async () => [], pagesUsed: async () => options.used ?? 0,
    } as unknown as SiteCrawlRepository,
    entitlements: {
      resolve: async () => ({ planId: options.planId ?? 'starter' }),
      getLimit: async () => (options.limit === undefined ? 200 : options.limit),
    },
    usage: { period: async () => ({ start: new Date('2026-12-05'), end: new Date('2027-01-05') }) },
    discover,
  });
  return { run: () => scheduler.run(signal, now), createCrawl, moveSchedule, discover };
}
const nextMonth = new Date('2027-01-24T10:00:00Z');

describe('SiteCrawlScheduler', () => {
  it('adds to what is known, once per due time, and plans the next round', async () => {
    const t = setup();
    expect(await t.run()).toBe(true);
    expect(t.createCrawl).toHaveBeenCalledWith({
      workspaceId: 'ws', sourceId: 'src', requestedBy: null, mode: 'merge', scanners: 2,
      urls: [`${HOME}services`, `${HOME}contact`], idempotencyKey: 'scheduled:src:2026-12-24T09:00:00.000Z',
      quota: { limit: 200, since: new Date('2026-12-05') },
    });
    expect(t.moveSchedule).toHaveBeenCalledWith(expect.objectContaining({ sourceId: 'src' }), nextMonth);
  });

  it('does nothing when nothing is due', async () => {
    const t = setup({ due: null });
    expect(await t.run()).toBe(false);
    expect(t.moveSchedule).not.toHaveBeenCalled();
  });

  it('skips a workspace on Free, and keeps its choice', async () => {
    const t = setup({ planId: 'free' });
    await t.run();
    expect(t.createCrawl).not.toHaveBeenCalled();
    expect(t.moveSchedule).toHaveBeenCalledWith(expect.objectContaining({ sourceId: 'src' }), nextMonth);
  });

  it('runs the first crawl of a website once, also on Free, up to the plan', async () => {
    const urls = Array.from({ length: 50 }, (_, i) => ({ url: `${HOME}page/${i}` }));
    const t = setup({ due: { every: 'off' }, planId: 'free', active: [], used: 5, limit: 30, discover: async () => ({ urls, complete: true }) });
    await t.run();
    expect(t.createCrawl).toHaveBeenCalledWith(expect.objectContaining({ requestedBy: null, scanners: 1, urls: urls.slice(0, 25).map(({ url }) => url) }));
    expect(t.moveSchedule).toHaveBeenCalledWith(expect.objectContaining({ sourceId: 'src' }), null);
  });

  it('gives up a first crawl that has no quota or meets an open crawl', async () => {
    const full = setup({ due: { every: 'off' }, used: 200 });
    await full.run();
    expect(full.createCrawl).not.toHaveBeenCalled();
    expect(full.moveSchedule).toHaveBeenCalledWith(expect.anything(), null);
    const open = setup({ due: { every: 'off' }, createCrawl: async () => Promise.reject(new SiteCrawlActiveError()) });
    await open.run();
    expect(open.moveSchedule).toHaveBeenCalledWith(expect.anything(), null);
  });

  it('skips this round when a crawl is open', async () => {
    const t = setup({ createCrawl: async () => Promise.reject(new SiteCrawlActiveError()) });
    await t.run();
    expect(t.moveSchedule).toHaveBeenCalledWith(expect.objectContaining({ sourceId: 'src' }), nextMonth);
  });

  it('waits for the next period when the quota is used up', async () => {
    const full = setup({ used: 200 });
    await full.run();
    expect(full.discover).not.toHaveBeenCalled();
    expect(full.moveSchedule).toHaveBeenCalledWith(expect.objectContaining({ sourceId: 'src' }), new Date('2027-01-05'));
    const taken = setup({ createCrawl: async () => Promise.reject(new SiteQuotaExceededError(200, 199, 2)) });
    await taken.run();
    expect(taken.moveSchedule).toHaveBeenCalledWith(expect.objectContaining({ sourceId: 'src' }), new Date('2027-01-05'));
  });

  it('reads an external page again without looking around', async () => {
    const t = setup({ due: { kind: 'external_page', baseUrl: `${HOME}landing` }, active: [`${HOME}landing`] });
    await t.run();
    expect(t.discover).not.toHaveBeenCalled();
    expect(t.createCrawl).toHaveBeenCalledWith(expect.objectContaining({ urls: [`${HOME}landing`] }));
  });

  it('starts nothing when no page is left', async () => {
    const t = setup({ due: { kind: 'external_page' }, active: [] });
    await t.run();
    expect(t.createCrawl).not.toHaveBeenCalled();
    expect(t.moveSchedule).toHaveBeenCalledWith(expect.objectContaining({ sourceId: 'src' }), nextMonth);
  });

  it('leaves the source to be tried again after an unexpected error', async () => {
    const t = setup({ createCrawl: async () => Promise.reject(new Error('database is away')) });
    await expect(t.run()).rejects.toThrow('database is away');
    expect(t.moveSchedule).not.toHaveBeenCalled();
  });

  it('proposes monthly for a first crawl on a paid plan only', async () => {
    const first = (planId: string) =>
      new SiteCrawlScheduler({
        repo: {} as SiteCrawlRepository, usage: {} as never, discover: jest.fn(),
        entitlements: { resolve: async () => ({ planId }), getLimit: async () => null },
      }).firstSchedule('ws' as WorkspaceId, now);
    expect(await first('starter')).toEqual({ every: 'monthly', next: nextMonth });
    expect(await first('free')).toBeNull();
  });
});
