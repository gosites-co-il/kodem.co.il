import type { PublishPlan, PublishState, SiteCrawlErrorCode, SiteFailureReason, WorkspaceId } from '@kodem/contracts';
import { SiteCrawlStateError, type CollectedPage, type CrawlJob, type SiteCrawlRepository, type UrlJob, type UrlResult } from '@kodem/database';
import { SiteCrawlRunner } from './site-crawl-runner';
import type { DiscoveryResult } from './site-discovery';
import { HostBusyError, type PageFetch } from './site-fetcher';

const HOME = 'https://site.co.il/';
const pages = (count: number) => Array.from({ length: count }, (_, i) => `${HOME}p${i}`);
const html = (text: string) => `<html><body><p>${text}</p></body></html>`;

/** One crawl in memory, with the queue rules the runner depends on. */
class MemoryRepo {
  phase: 'pending' | 'fetching' | 'finishing' | 'over' = 'pending';
  queue: { job: UrlJob; status: string }[] = [];
  results = new Map<string, UrlResult>();
  staged: (CollectedPage & { id: string })[] = [];
  released: string[] = [];
  postponed: [string, number][] = [];
  outcome: string[] = [];
  queued: { goneChecks: string[]; unlisted: string[]; discoveryComplete: boolean; discoveredUrls: string[] } | null = null;
  plan: PublishPlan | null = null;
  constructor(readonly job: CrawlJob, readonly active: string[] = []) {}

  async claimPreparation() {
    if (this.phase !== 'pending') return null;
    this.phase = 'fetching';
    return this.job;
  }
  async activeUrls() {
    return this.active;
  }
  async queueUrls(_job: CrawlJob, input: NonNullable<MemoryRepo['queued']>) {
    this.queued = input;
    const add = (kind: UrlJob['kind']) => (url: string) =>
      this.queue.push({ status: 'queued', job: { id: url, crawl: this.job, url, kind, attempt: 1 } });
    this.job.urls.forEach((url) => add(input.unlisted.includes(url) ? 'unlisted' : 'page')(url));
    input.goneChecks.forEach(add('gone_check'));
  }
  async claimUrl() {
    const item = this.queue.find((row) => row.status === 'queued');
    if (!item) return null;
    item.status = 'claimed';
    return item.job;
  }
  async renewUrl() {
    return undefined;
  }
  async releaseUrl(job: UrlJob) {
    this.released.push(job.url);
  }
  async postponeUrl(job: UrlJob, waitMs: number) {
    this.postponed.push([job.url, waitMs]);
  }
  async completeUrl(job: UrlJob, result: UrlResult) {
    const item = this.queue.find((row) => row.job === job);
    if (item) item.status = 'done';
    this.results.set(job.url, result);
    if ('page' in result) this.staged.push({ ...result.page, id: `id:${job.url}` });
  }
  async claimFinish() {
    if (this.phase !== 'fetching' || !this.queued || this.queue.some((row) => row.status !== 'done')) return null;
    this.phase = 'finishing';
    return this.job;
  }
  async stagedPages() {
    return this.staged;
  }
  async settle(_job: CrawlJob, { duplicateIds }: { duplicateIds: string[] }) {
    this.staged = this.staged.filter((page) => !duplicateIds.includes(page.id));
    const failures = [...this.results].flatMap(([url, result]) => ('failure' in result ? [{ url, reason: result.failure }] : []));
    const gone = [...this.results.values()].filter((result) => 'gone' in result && result.gone).length;
    return { succeeded: this.staged.length, failures, gone, hasActivePages: this.active.length > 0 };
  }
  async publish(_ws: WorkspaceId, _id: string, from: string, plan: (state: PublishState) => PublishPlan) {
    this.outcome.push(`publish:${from}`);
    this.plan = plan({ mode: this.job.mode, active: [], staged: this.staged, failures: [], goneUrls: [], excludedUrls: [] });
  }
  async awaitApproval() {
    this.outcome.push('await');
  }
  async fail(_job: CrawlJob, code: SiteCrawlErrorCode) {
    this.outcome.push(`fail:${code}`);
  }
}

function setup(
  urls: string[],
  options: {
    active?: string[]; kind?: CrawlJob['kind']; found?: DiscoveryResult;
    fetchPage?: (url: string, signal: AbortSignal) => Promise<PageFetch>;
  } = {},
) {
  const job: CrawlJob = {
    id: 'c', workspaceId: 'ws' as WorkspaceId, sourceId: 's', baseUrl: HOME, kind: options.kind ?? 'website', mode: 'replace', urls, scanners: 4,
  };
  const repo = new MemoryRepo(job, options.active);
  const fetched: string[] = [];
  const intervals: number[] = [];
  const scheduled = { due: 0, checks: 0 };
  let clock = 0;
  const discover = jest.fn(async () => options.found ?? { urls: [], complete: false });
  const runner = () =>
    new SiteCrawlRunner({
      repo: repo as unknown as SiteCrawlRepository,
      discover,
      now: () => clock,
      scheduler: {
        run: async () => {
          scheduled.checks += 1;
          return scheduled.due-- > 0;
        },
        firstSchedule: async () => null,
      },
      createFetcher: (minIntervalMs) => {
        intervals.push(minIntervalMs);
        return {
          fetchPage: async (url: string, signal: AbortSignal) => {
            fetched.push(url);
            return options.fetchPage ? options.fetchPage(url, signal) : { ok: true, url, status: 200, body: html(url) };
          },
        } as never;
      },
    });
  const signal = new AbortController().signal;
  const run = async (instance = runner()) => {
    while (await instance.step(signal));
  };
  const wait = (ms: number) => {
    clock += ms;
  };
  return { repo, runner, run, fetched, intervals, discover, scheduled, wait };
}
const failWith = (reason: SiteFailureReason): PageFetch => ({ ok: false, reason });

describe('SiteCrawlRunner preparing', () => {
  it('checks active pages that a complete discovery no longer lists, 50 at most', async () => {
    const t = setup([`${HOME}a`], { active: [HOME, `${HOME}a`, ...pages(60)], found: { urls: [{ url: HOME }], complete: true } });
    await t.runner().step(new AbortController().signal);
    expect(t.repo.queued?.goneChecks).toEqual(pages(50));
    expect(t.repo.queued?.discoveryComplete).toBe(true);
  });

  it('checks nothing after a partial discovery', async () => {
    const t = setup([`${HOME}a`], { active: pages(3), found: { urls: [{ url: HOME }], complete: false } });
    await t.runner().step(new AbortController().signal);
    expect(t.repo.queued?.goneChecks).toEqual([]);
  });

  it('treats a chosen active page that the site no longer lists as gone when it is missing', async () => {
    const t = setup([HOME, `${HOME}old`, `${HOME}typed`], {
      active: [HOME, `${HOME}old`],
      found: { urls: [{ url: HOME }], complete: true },
      fetchPage: async (url) => (url === HOME ? { ok: true, url, status: 200, body: html('x') } : failWith('not_found')),
    });
    await t.run();
    expect(t.repo.results.get(`${HOME}old`)).toEqual({ gone: true });
    expect(t.repo.results.get(`${HOME}typed`)).toEqual({ failure: 'not_found' });
  });

  it('only reports a missing page when the list of the site is partial', async () => {
    const t = setup([`${HOME}old`], {
      active: [`${HOME}old`], found: { urls: [], complete: false }, fetchPage: async () => failWith('not_found'),
    });
    await t.run();
    expect(t.repo.results.get(`${HOME}old`)).toEqual({ failure: 'not_found' });
  });

  it('remembers which pages the site had', async () => {
    const t = setup([HOME], { found: { urls: [{ url: HOME }, { url: `${HOME}a` }], complete: true } });
    await t.runner().step(new AbortController().signal);
    expect(t.repo.queued?.discoveredUrls).toEqual([HOME, `${HOME}a`]);
  });

  it('does not discover for an external page', async () => {
    const t = setup([`${HOME}landing`], { kind: 'external_page', active: [`${HOME}landing`] });
    await t.run();
    expect(t.discover).not.toHaveBeenCalled();
    expect(t.repo.outcome).toEqual(['publish:running']);
  });
});

describe('SiteCrawlRunner reading', () => {
  it('stores the text of a page, at the pace of the plan', async () => {
    const t = setup([`${HOME}a`]);
    await t.run();
    expect(t.repo.results.get(`${HOME}a`)).toMatchObject({ page: { url: `${HOME}a`, text: `${HOME}a`, httpStatus: 200, extractionVersion: 1 } });
    expect(new Set(t.intervals)).toEqual(new Set([250]));
  });

  it('keeps the chosen address of a page that redirects', async () => {
    const t = setup([`${HOME}a`], { fetchPage: async () => ({ ok: true, url: `${HOME}new`, status: 200, body: html('x') }) });
    await t.run();
    expect(t.repo.staged[0].url).toBe(`${HOME}a`);
  });

  it('fails a page without text', async () => {
    const t = setup([`${HOME}a`], { fetchPage: async (url) => ({ ok: true, url, status: 200, body: '<div id="root"></div>' }) });
    await t.run();
    expect(t.repo.results.get(`${HOME}a`)).toEqual({ failure: 'empty' });
    expect(t.repo.outcome).toEqual(['fail:no_pages_succeeded']);
  });

  it.each([
    [failWith('not_found'), true],
    [failWith('server_error'), false],
    [{ ok: true, url: `${HOME}p0`, status: 200, body: html('x') } as PageFetch, false],
  ])('a check of a missing page that answers %j', async (answer, gone) => {
    const t = setup([`${HOME}a`], {
      active: pages(1), found: { urls: [{ url: HOME }], complete: true },
      fetchPage: async (url) => (url === `${HOME}p0` ? answer : { ok: true, url, status: 200, body: html('a') }),
    });
    await t.run();
    expect(t.repo.results.get(`${HOME}p0`)).toEqual({ gone });
  });

  it('gives the page back when its site has to be left alone for a while', async () => {
    const t = setup([HOME], { fetchPage: async () => Promise.reject(new HostBusyError(600_000)) });
    await t.run();
    expect(t.repo.postponed).toEqual([[HOME, 600_000]]);
    expect(t.repo.results.size).toBe(0);
  });

  it('returns the page to the queue on shutdown, without a failure', async () => {
    const stop = new AbortController();
    const t = setup([`${HOME}a`], {
      fetchPage: async (_url, signal) => {
        stop.abort();
        signal.throwIfAborted();
        return failWith('network');
      },
    });
    const runner = t.runner();
    await runner.step(stop.signal); // prepares
    await runner.step(stop.signal); // reads
    expect(await runner.step(stop.signal)).toBe(false);
    expect(t.repo.released).toEqual([`${HOME}a`]);
    expect(t.repo.results.size).toBe(0);
  });
});

describe('SiteCrawlRunner finishing', () => {
  it('waits for the owner when most pages of a replace failed', async () => {
    const t = setup(pages(20), {
      active: pages(20),
      fetchPage: async (url) => (/p[01]$/.test(url) ? { ok: true, url, status: 200, body: html(url) } : failWith('timeout')),
    });
    await t.run();
    expect(t.repo.outcome).toEqual(['await']);
  });

  it('joins pages that share a canonical and a text', async () => {
    const body = `<link rel="canonical" href="${HOME}p0">${html('same')}`;
    const t = setup(pages(2), { fetchPage: async (url) => ({ ok: true, url, status: 200, body }) });
    await t.run();
    expect(t.repo.plan?.activate).toEqual([{ id: `id:${HOME}p0`, change: 'new' }]);
  });

  it('reads each page once and finishes once with four scanners', async () => {
    const t = setup(pages(12));
    await Promise.all(Array.from({ length: 4 }, () => t.run()));
    await t.run();
    expect([...t.fetched].sort()).toEqual(pages(12).sort());
    expect(t.repo.outcome).toEqual(['publish:running']);
  });

  it('accepts that the owner canceled the crawl at the last moment', async () => {
    const t = setup(pages(1));
    t.repo.publish = async () => {
      throw new SiteCrawlStateError('canceled');
    };
    await expect(t.run()).resolves.toBeUndefined();
  });
});

describe('SiteCrawlRunner schedule', () => {
  it('looks for due crawls once a minute, and sooner while there are more', async () => {
    const t = setup([]);
    t.repo.phase = 'over';
    const runner = t.runner();
    const step = () => runner.step(new AbortController().signal);
    await step();
    await step();
    expect(t.scheduled.checks).toBe(1);
    t.wait(60_000);
    t.scheduled.due = 1;
    expect(await step()).toBe(true);
    await step();
    expect(t.scheduled.checks).toBe(2);
    t.wait(5_000);
    await step();
    expect(t.scheduled.checks).toBe(3);
  });
});
