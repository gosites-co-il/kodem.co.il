import type { PublishPlan, PublishState, UserId, WorkspaceId } from '@kodem/contracts';
import { AdminRepository } from './admin-repository';
import { PrismaClient } from './client';
import { MemberRepository } from './platform-repositories';
import { NotificationOutboxRepository } from './saas-repositories';
import {
  SiteCrawlActiveError,
  SiteCrawlNotFoundError,
  SiteCrawlRepository,
  SiteCrawlStateError,
  SiteQuotaExceededError,
  SiteSourceLimitError,
  type CollectedPage,
  type CrawlJob,
  type UrlJob,
} from './site-crawl-repository';
import { SiteExportRepository } from './site-export-repository';

jest.setTimeout(20_000);

/**
 * These rules live in PostgreSQL, so they need a real, disposable database:
 * TEST_DATABASE_URL. It never falls back to DATABASE_URL.
 */
const testUrl = process.env['TEST_DATABASE_URL'];
if (!testUrl) console.warn('Skipping the site crawl repository tests: TEST_DATABASE_URL is not set.');

const BASE = 'https://s.co.il/';
const USER = 'usr_site_crawl' as UserId;
const since = new Date(Date.now() - 86_400_000);
let counter = 0;

const collected = (url: string, contentHash = 'h1'): CollectedPage => ({
  url, canonicalUrl: null, title: 'T', text: 'טקסט', contentHash, httpStatus: 200, extractionVersion: 1,
  language: 'he', structuredData: [],
});

/** Publishes everything staged over whatever is active, as the engine would in replace mode. */
const replaceAll = (state: PublishState): PublishPlan => {
  const staged = new Map(state.staged.map((page) => [page.url, page]));
  const unchanged = state.active.filter((page) => staged.get(page.url)?.contentHash === page.contentHash);
  const kept = new Set(unchanged.map((page) => page.url));
  const usable = state.staged.filter((page) => !state.excludedUrls.includes(page.url));
  return {
    activate: usable.filter((page) => !kept.has(page.url)).map(({ id }) => ({ id, change: 'new' })),
    keep: unchanged.map((page) => page.id),
    supersede: state.active.filter((page) => !kept.has(page.url) && !state.goneUrls.includes(page.url)).map((page) => page.id),
    absent: state.active.filter((page) => state.goneUrls.includes(page.url)).map((page) => page.id),
    discard: state.staged.filter((page) => kept.has(page.url) || !usable.includes(page)).map((page) => page.id),
    counts: { added: usable.length, changed: 0, unchanged: kept.size, absent: 0 },
  };
};

(testUrl ? describe : describe.skip)('SiteCrawlRepository', () => {
  let db: PrismaClient;
  let repo: SiteCrawlRepository;
  let ws: WorkspaceId;

  beforeAll(async () => {
    process.env['DATABASE_URL'] = testUrl;
    db = new PrismaClient({ datasourceUrl: testUrl });
    repo = new SiteCrawlRepository(db);
    await db.user.upsert({ where: { id: USER }, update: {}, create: { id: USER, email: 'crawl@test.local', name: 'Crawl' } });
  });
  afterAll(async () => {
    await db.$disconnect();
  });
  beforeEach(async () => {
    await db.siteCrawl.deleteMany();
    await db.siteHostSlot.deleteMany();
    ws = await newWorkspace();
  });

  async function newWorkspace(): Promise<WorkspaceId> {
    const id = `ws_${Date.now()}_${(counter += 1)}`;
    await db.workspace.create({ data: { id, name: id, slug: id, ownerId: USER } });
    return id as WorkspaceId;
  }
  const source = (path = '', workspaceId = ws) =>
    repo.upsertSource({ workspaceId, kind: path ? 'external_page' : 'website', baseUrl: BASE + path, host: 's.co.il' });
  const urls = (count: number, prefix = 'p') => Array.from({ length: count }, (_, i) => `${BASE}${prefix}${i}`);
  const start = (sourceId: string, list: string[], extra: { scanners?: number; limit?: number | null; key?: string } = {}) =>
    repo.createCrawl({
      workspaceId: ws, sourceId, requestedBy: USER, mode: 'replace', urls: list, scanners: extra.scanners ?? 2,
      idempotencyKey: extra.key ?? `k${(counter += 1)}`, quota: { limit: extra.limit ?? null, since },
    });
  const prepare = async (
    goneChecks: string[] = [], extra: { unlisted?: string[]; discoveredUrls?: string[] } = {},
  ): Promise<CrawlJob> => {
    const job = await repo.claimPreparation();
    if (!job) throw new Error('nothing to prepare');
    await repo.queueUrls(job, { goneChecks, unlisted: [], discoveryComplete: true, discoveredUrls: [], ...extra });
    return job;
  };
  const drain = async (result: (job: UrlJob) => Parameters<SiteCrawlRepository['completeUrl']>[1]) => {
    for (let job = await repo.claimUrl(); job; job = await repo.claimUrl()) await repo.completeUrl(job, result(job));
  };
  const finish = async (): Promise<CrawlJob> => {
    const job = await repo.claimFinish();
    if (!job) throw new Error('nothing to finish');
    await repo.settle(job, { duplicateIds: [] });
    return job;
  };
  const crawlAll = async (sourceId: string, list: string[], hash: string, publish = replaceAll) => {
    const view = await start(sourceId, list);
    await prepare();
    await drain((job) => ({ page: collected(job.url, hash) }));
    await finish();
    await repo.publish(ws, view.id, 'running', publish);
    return view.id;
  };
  const events = async (type: string) =>
    db.event.count({ where: { workspaceId: ws, type: `setup.${type}` } });
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

  describe('starting', () => {
    it('allows one crawl per source', async () => {
      const { id } = await source();
      const results = await Promise.allSettled([start(id, urls(1)), start(id, urls(1))]);
      const failed = results.filter((r) => r.status === 'rejected');
      expect(failed).toHaveLength(1);
      expect(failed[0].reason).toBeInstanceOf(SiteCrawlActiveError);
    });

    it('never reserves more than the quota', async () => {
      const [a, b] = [await source(), await source('x')];
      const results = await Promise.allSettled([start(a.id, urls(20), { limit: 30 }), start(b.id, urls(20), { limit: 30 })]);
      const failed = results.filter((r) => r.status === 'rejected');
      expect(failed).toHaveLength(1);
      expect(failed[0].reason).toBeInstanceOf(SiteQuotaExceededError);
      expect(failed[0].reason).toMatchObject({ limit: 30, used: 20, requested: 20 });
      expect(await repo.pagesUsed(ws, since)).toBe(20);
    });

    it('returns the same crawl for the same key', async () => {
      const { id } = await source();
      const first = await start(id, urls(1), { key: 'same' });
      expect((await start(id, urls(1), { key: 'same' })).id).toBe(first.id);
      expect(await events('site_crawl.started')).toBe(1);
    });

    it('allows five external sources', async () => {
      for (let i = 0; i < 5; i += 1) await source(`e${i}`);
      await expect(source('e5')).rejects.toBeInstanceOf(SiteSourceLimitError);
      await expect(source('e0')).resolves.toMatchObject({ kind: 'external_page' });
    });

    it('gives the place of an external page that was never read to a new one', async () => {
      for (let i = 0; i < 5; i += 1) {
        const { id } = await source(`e${i}`);
        if (i === 0) await crawlAll(id, [`${BASE}e0`], 'h1');
        else await start(id, [`${BASE}e${i}`]);
      }
      await expect(source('e5')).rejects.toBeInstanceOf(SiteSourceLimitError);
      const open = await db.siteCrawl.findMany({ where: { workspaceId: ws, status: 'pending' } });
      await repo.cancel(ws, open[0].id);
      await expect(source('e5')).resolves.toMatchObject({ kind: 'external_page' });
      expect(await db.siteSource.count({ where: { workspaceId: ws } })).toBe(5);
      expect(await db.siteSource.count({ where: { id: open[0].sourceId } })).toBe(0);
    });

    it('removes a source that was never read, and no other', async () => {
      const { id } = await source();
      const crawl = await start(id, urls(1));
      await expect(repo.deleteSource(ws, id)).rejects.toBeInstanceOf(SiteCrawlStateError);
      await repo.cancel(ws, crawl.id);
      await expect(repo.deleteSource(await newWorkspace(), id)).rejects.toBeInstanceOf(SiteCrawlNotFoundError);
      await repo.deleteSource(ws, id);
      await expect(repo.getSource(ws, id)).rejects.toBeInstanceOf(SiteCrawlNotFoundError);
      expect(await db.event.count({ where: { workspaceId: ws, type: 'setup.site_source.deleted' } })).toBe(1);

      const read = await source();
      await crawlAll(read.id, urls(1), 'h1');
      await expect(repo.deleteSource(ws, read.id)).rejects.toBeInstanceOf(SiteCrawlStateError);
    });
  });

  describe('the pages a site had', () => {
    it('are remembered whole after an owner chose, and page by page after a scheduled crawl', async () => {
      const { id: sourceId } = await source();
      expect(await repo.knownUrls(ws, sourceId)).toBeNull();
      const first = await start(sourceId, urls(1));
      await prepare([], { discoveredUrls: urls(3) });
      expect((await repo.knownUrls(ws, sourceId))?.sort()).toEqual(urls(3));
      await repo.cancel(ws, first.id);
      await repo.createCrawl({
        workspaceId: ws, sourceId, requestedBy: null, mode: 'merge', urls: urls(4), scanners: 1, idempotencyKey: 's', quota: { limit: null, since },
      });
      await prepare([], { discoveredUrls: urls(6) });
      expect((await repo.knownUrls(ws, sourceId))?.sort()).toEqual(urls(4));
      expect(await repo.knownUrls(await newWorkspace(), sourceId)).toBeNull();
    });
  });

  describe('the queue', () => {
    it('leaves a crawl alone until its site may be read again, and serves the others', async () => {
      const slow = await start((await source()).id, urls(3));
      await prepare();
      const job = await repo.claimUrl();
      if (!job) throw new Error('nothing to read');
      await repo.postponeUrl(job, 600_000);
      expect(await repo.claimUrl()).toBeNull();
      const other = await start((await source('x')).id, [`${BASE}x`]);
      await prepare();
      expect((await repo.claimUrl())?.crawl.id).toBe(other.id);
      await db.siteCrawl.update({ where: { id: slow.id }, data: { resumeAt: minutesAgo(1) } });
      expect(await repo.claimUrl()).toMatchObject({ url: job.url, attempt: 1 });
    });

    it('counts a chosen page that is gone as neither read nor failed', async () => {
      const { id: sourceId } = await source();
      const list = urls(3);
      await crawlAll(sourceId, list, 'h1');
      const crawl = await start(sourceId, list);
      await prepare([], { unlisted: [list[2]] });
      await drain((job) => (job.kind === 'unlisted' ? { gone: true } : { page: collected(job.url, 'h1') }));
      const job = await repo.claimFinish();
      if (!job) throw new Error('nothing to finish');
      expect(await repo.settle(job, { duplicateIds: [] })).toMatchObject({ succeeded: 2, failures: [], gone: 1 });
      await repo.publish(ws, crawl.id, 'running', replaceAll);
      expect((await repo.listPages(ws)).pages.map((page) => page.status)).toEqual(['active', 'active', 'absent']);
    });

    it('hands out as many pages as the crawl has scanners', async () => {
      await start((await source()).id, urls(10), { scanners: 4 });
      await prepare();
      const jobs = await Promise.all(Array.from({ length: 6 }, () => repo.claimUrl()));
      const taken = jobs.flatMap((job) => job?.url ?? []);
      expect(new Set(taken).size).toBe(4);
      expect(taken).toHaveLength(4);
    });

    it('does not let a large crawl hold back a small one', async () => {
      await start((await source()).id, urls(1000), { scanners: 6 });
      await prepare();
      await repo.claimUrl();
      const small = await start((await source('small')).id, urls(3, 's'));
      await prepare();
      const next = [await repo.claimUrl(), await repo.claimUrl()];
      expect(next.map((job) => job?.crawl.id)).toContain(small.id);
    });

    it('gives the page of a dead scanner to another, and ignores its late answer', async () => {
      const view = await start((await source()).id, urls(1));
      await prepare();
      const dead = (await repo.claimUrl()) as UrlJob;
      expect(await repo.claimUrl()).toBeNull();
      await db.siteCrawlUrl.updateMany({ where: { crawlId: view.id }, data: { claimedAt: minutesAgo(3) } });
      const second = (await repo.claimUrl()) as UrlJob;
      expect(second.url).toBe(dead.url);
      await repo.completeUrl(dead, { page: collected(dead.url, 'late') });
      expect(await db.siteCrawlPage.count({ where: { crawlId: view.id } })).toBe(0);
      await repo.completeUrl(second, { page: collected(second.url, 'second') });
      await repo.completeUrl(second, { page: collected(second.url, 'again') });
      expect(await db.siteCrawlPage.findMany({ where: { crawlId: view.id }, select: { contentHash: true } })).toEqual([
        { contentHash: 'second' },
      ]);
    });

    it('fails a page after two dead scanners, and lets the crawl finish', async () => {
      const view = await start((await source()).id, urls(1));
      await prepare();
      for (let i = 0; i < 2; i += 1) {
        expect(await repo.claimUrl()).not.toBeNull();
        await db.siteCrawlUrl.updateMany({ where: { crawlId: view.id }, data: { claimedAt: minutesAgo(3) } });
      }
      expect(await repo.claimUrl()).toBeNull();
      await finish();
      expect((await repo.getCrawl(ws, view.id)).failures).toEqual([{ url: `${BASE}p0`, reason: 'timeout' }]);
    });

    it('keeps the claim of a scanner that is still waiting', async () => {
      const view = await start((await source()).id, urls(1));
      await prepare();
      const job = (await repo.claimUrl()) as UrlJob;
      await db.siteCrawlUrl.updateMany({ where: { crawlId: view.id }, data: { claimedAt: minutesAgo(3) } });
      await repo.renewUrl(job);
      expect(await repo.claimUrl()).toBeNull();
    });

    it('puts a released page back without counting the attempt', async () => {
      await start((await source()).id, urls(1));
      await prepare();
      for (let i = 0; i < 3; i += 1) await repo.releaseUrl((await repo.claimUrl()) as UrlJob);
      expect(await repo.claimUrl()).not.toBeNull();
    });

    it('gives up on a site after three blocked answers in a row', async () => {
      const view = await start((await source()).id, urls(6));
      await prepare();
      await drain(() => ({ failure: 'forbidden' }));
      await finish();
      const { failures } = await repo.getCrawl(ws, view.id);
      expect(failures.map((failure) => failure.reason)).toEqual(Array(6).fill('forbidden'));
    });

    it('reports progress while it runs', async () => {
      const view = await start((await source()).id, urls(3));
      await prepare([`${BASE}old`]);
      await repo.completeUrl((await repo.claimUrl()) as UrlJob, { page: collected(`${BASE}p0`) });
      await repo.completeUrl((await repo.claimUrl()) as UrlJob, { failure: 'timeout' });
      expect(await repo.getCrawl(ws, view.id)).toMatchObject({ status: 'running', total: 3, processed: 2, saved: 1, failed: 1 });
    });
  });

  describe('finishing', () => {
    it('publishes once: one event, one charge, one active version per page', async () => {
      const { id } = await source();
      await crawlAll(id, urls(2), 'h1');
      const second = await crawlAll(id, urls(2), 'h2');
      expect(await events('site_crawl.completed')).toBe(2);
      expect(await db.siteCrawlPage.count({ where: { sourceId: id, status: 'active' } })).toBe(2);
      expect(await db.siteCrawlPage.count({ where: { sourceId: id, status: 'superseded' } })).toBe(2);
      expect(await repo.pagesUsed(ws, since)).toBe(4);
      await expect(repo.publish(ws, second, 'running', replaceAll)).rejects.toBeInstanceOf(SiteCrawlStateError);
    });

    it('changes nothing when publishing fails', async () => {
      const { id } = await source();
      await crawlAll(id, urls(1), 'h1');
      const before = await db.siteCrawlPage.findMany({ where: { sourceId: id } });
      await expect(
        crawlAll(id, urls(1), 'h2', () => {
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');
      expect(await db.siteCrawlPage.findMany({ where: { sourceId: id, status: 'active' } })).toEqual(before);
      expect(await events('site_crawl.completed')).toBe(1);
    });

    it('marks an unchanged page without adding a version', async () => {
      await db.businessProfile.create({ data: { workspaceId: ws, name: 'עסק' } });
      const { id } = await source();
      await crawlAll(id, urls(1), 'h1');
      const analysis = await repo.claimAnalysis();
      if (!analysis) throw new Error('nothing to analyze');
      await repo.finishAnalysis(analysis, 'done');
      await crawlAll(id, urls(1), 'h1');
      const { pages } = await repo.listPages(ws);
      expect(pages).toMatchObject([{ url: `${BASE}p0`, status: 'active', change: 'unchanged' }]);
      expect(await db.siteCrawlPage.count({ where: { sourceId: id } })).toBe(1);
    });

    it('charges once when settling is repeated, duplicates included', async () => {
      await start((await source()).id, urls(3));
      await prepare();
      await drain((job) => ({ page: collected(job.url) }));
      const job = (await repo.claimFinish()) as CrawlJob;
      const staged = await repo.stagedPages(job);
      const first = await repo.settle(job, { duplicateIds: [staged[0].id] });
      expect(await repo.settle(job, { duplicateIds: [] })).toEqual(first);
      expect(first).toEqual({ succeeded: 2, failures: [], gone: 0, hasActivePages: false });
      expect(await db.usageEvent.findMany({ where: { workspaceId: ws }, select: { metric: true, quantity: true } })).toEqual([
        { metric: 'site_pages', quantity: 3 },
      ]);
    });

    it('fails a crawl whose last phase was claimed twice and never finished', async () => {
      const view = await start((await source()).id, urls(1));
      await prepare();
      await drain((job) => ({ page: collected(job.url) }));
      for (let i = 0; i < 2; i += 1) {
        expect(await repo.claimFinish()).not.toBeNull();
        await db.siteCrawl.updateMany({ where: { id: view.id }, data: { claimedAt: minutesAgo(3) } });
      }
      expect(await repo.claimFinish()).toBeNull();
      expect(await repo.getCrawl(ws, view.id)).toMatchObject({ status: 'failed', errorCode: 'interrupted' });
      expect(await db.siteCrawlPage.count({ where: { crawlId: view.id } })).toBe(0);
      expect(await events('site_crawl.failed')).toBe(1);
    });

    it('stops a crawl after 60 minutes with what it has', async () => {
      const view = await start((await source()).id, urls(2));
      await prepare();
      await repo.completeUrl((await repo.claimUrl()) as UrlJob, { page: collected(`${BASE}p0`) });
      expect(await repo.claimFinish()).toBeNull();
      await db.siteCrawl.updateMany({ where: { id: view.id }, data: { startedAt: minutesAgo(61) } });
      const job = (await repo.claimFinish()) as CrawlJob;
      expect(await repo.settle(job, { duplicateIds: [] })).toMatchObject({
        succeeded: 1, failures: [{ url: `${BASE}p1`, reason: 'timeout' }],
      });
    });

    it('waits for approval, and a newer crawl cancels it', async () => {
      const { id } = await source();
      const view = await start(id, urls(1));
      await prepare();
      await drain((job) => ({ page: collected(job.url) }));
      await repo.awaitApproval(await finish());
      expect((await repo.getCrawl(ws, view.id)).status).toBe('awaiting_approval');
      await start(id, urls(1));
      expect((await repo.getCrawl(ws, view.id)).status).toBe('canceled');
      expect(await events('site_crawl.canceled')).toBe(1);
      expect(await db.siteCrawlPage.count({ where: { crawlId: view.id } })).toBe(0);
    });

    it('cancels a running crawl, charging only what it read', async () => {
      const view = await start((await source()).id, urls(5));
      await prepare();
      const [done, late] = [(await repo.claimUrl()) as UrlJob, (await repo.claimUrl()) as UrlJob];
      await repo.completeUrl(done, { page: collected(done.url) });
      await repo.cancel(ws, view.id);
      await repo.completeUrl(late, { page: collected(late.url) });
      expect(await repo.claimUrl()).toBeNull();
      expect(await repo.pagesUsed(ws, since)).toBe(1);
      expect(await db.siteCrawlPage.count({ where: { crawlId: view.id } })).toBe(0);
      await expect(repo.cancel(ws, view.id)).rejects.toBeInstanceOf(SiteCrawlStateError);
    });

    it('survives owners and scanners working at the same moment', async () => {
      for (let i = 0; i < 8; i += 1) {
        const { id } = await source(`d${i}`);
        await crawlAll(id, urls(1, `d${i}-`), 'h1');
        const page = await db.siteCrawlPage.findFirstOrThrow({ where: { sourceId: id } });
        const view = await start(id, urls(2, `d${i}-`));
        await prepare();
        const jobs = [(await repo.claimUrl()) as UrlJob, (await repo.claimUrl()) as UrlJob];
        const owner = i % 2 ? repo.cancel(ws, view.id) : repo.deletePage(ws, page.id);
        await Promise.all([owner, ...jobs.map((job) => repo.completeUrl(job, { page: collected(job.url) }))]);
        await db.siteSource.deleteMany({ where: { id } });
      }
    });

    it('keeps the five newest previous versions of a page', async () => {
      const { id } = await source();
      for (let i = 1; i <= 8; i += 1) await crawlAll(id, urls(1), `h${i}`);
      const rows = await db.siteCrawlPage.findMany({ where: { sourceId: id }, orderBy: { version: 'asc' } });
      expect(rows.map((row) => [row.contentHash, row.status])).toEqual([
        ...['h3', 'h4', 'h5', 'h6', 'h7'].map((hash) => [hash, 'superseded']),
        ['h8', 'active'],
      ]);
    });

    it('marks a missing page absent, and shows it once when it returns', async () => {
      const { id } = await source();
      await crawlAll(id, urls(2), 'h1');
      const view = await start(id, urls(1));
      await prepare([`${BASE}p1`]);
      await drain((job) => (job.kind === 'gone_check' ? { gone: true } : { page: collected(job.url, 'h1') }));
      await finish();
      await repo.publish(ws, view.id, 'running', replaceAll);
      const list = async () => (await repo.listPages(ws)).pages.map((page) => [page.url, page.status]);
      expect(await list()).toEqual([[`${BASE}p0`, 'active'], [`${BASE}p1`, 'absent']]);
      await crawlAll(id, urls(2), 'h1');
      expect(await list()).toEqual([[`${BASE}p0`, 'active'], [`${BASE}p1`, 'active']]);
    });
  });

  describe('deleting', () => {
    it('removes every version, and a running crawl does not bring the page back', async () => {
      const { id } = await source();
      await crawlAll(id, urls(2), 'h1');
      const [page] = (await repo.listPages(ws)).pages;
      const view = await start(id, urls(2));
      await prepare();
      await repo.deletePage(ws, page.id);
      await drain((job) => ({ page: collected(job.url, 'h2') }));
      await finish();
      await repo.publish(ws, view.id, 'running', replaceAll);
      expect((await repo.listPages(ws)).pages.map((row) => row.url)).toEqual([`${BASE}p1`]);
      expect(await repo.excludedUrls(ws, id)).toEqual([page.url]);
      const deleted = await db.event.findFirstOrThrow({ where: { workspaceId: ws, type: 'setup.site_page.deleted' } });
      expect(JSON.parse(deleted.payload)).toEqual({ sourceId: id, versions: 1 });
      await start(id, urls(1));
      expect(await repo.excludedUrls(ws, id)).toEqual([]);
    });

    it('removes an external page together with its source', async () => {
      const { id } = await source('landing');
      await crawlAll(id, [`${BASE}landing`], 'h1');
      const [page] = (await repo.listPages(ws)).pages;
      await repo.deletePage(ws, page.id);
      expect(await repo.listPages(ws)).toEqual({ sources: [], pages: [] });
    });

    it('leaves nothing behind when the workspace is deleted', async () => {
      const { id } = await source();
      await crawlAll(id, urls(1), 'h1');
      await start(id, urls(2));
      await prepare();
      await new AdminRepository().deleteWorkspace(ws);
      const where = { where: { workspaceId: ws } };
      expect([
        await db.siteSource.count(where), await db.siteCrawl.count(where), await db.siteCrawlPage.count(where),
        await db.siteCrawlUrl.count(where), await db.event.count(where),
      ]).toEqual([0, 0, 0, 0, 0]);
    });
  });

  it('keeps workspaces apart', async () => {
    const { id } = await source();
    const crawlId = await crawlAll(id, urls(1), 'h1');
    const [page] = (await repo.listPages(ws)).pages;
    expect(await repo.getPage(ws, page.id)).toMatchObject({ text: 'טקסט', language: 'he' });
    const other = await newWorkspace();
    expect(await repo.getPage(other, page.id)).toBeNull();
    expect(await repo.listPages(other)).toEqual({ sources: [], pages: [] });
    const attempts = await Promise.allSettled<unknown>([
      repo.getCrawl(other, crawlId), repo.cancel(other, crawlId), repo.deletePage(other, page.id),
      repo.excludedUrls(other, id), repo.publish(other, crawlId, 'running', replaceAll),
      repo.createCrawl({
        workspaceId: other, sourceId: id, requestedBy: USER, mode: 'replace', urls: urls(1), scanners: 1,
        idempotencyKey: 'x', quota: { limit: null, since },
      }),
      repo.deleteSource(other, id),
    ]);
    expect(attempts).toHaveLength(7);
    for (const attempt of attempts) {
      expect(attempt).toMatchObject({ status: 'rejected', reason: expect.any(SiteCrawlNotFoundError) });
    }
  });

  describe('the pace of a site', () => {
    it('spaces out requests from all instances', async () => {
      const startedAt = Date.now();
      const starts = await Promise.all(
        Array.from({ length: 10 }, async () => (await repo.reserveHostSlot('h.co.il', 100)) + Date.now() - startedAt),
      );
      starts.sort((a, b) => a - b);
      for (let i = 1; i < 10; i += 1) expect(starts[i] - starts[i - 1]).toBeGreaterThan(900);
      expect(starts[9]).toBeLessThan(12_000);
    });

    it('takes no turn that is further away than the caller waits', async () => {
      await repo.reserveHostSlot('h.co.il', 60_000);
      const wait = await repo.reserveHostSlot('h.co.il', 60_000, 10_000);
      expect(wait).toBeGreaterThan(55_000);
      expect(await repo.reserveHostSlot('h.co.il', 60_000)).toBeLessThanOrEqual(wait);
    });

    it('makes everybody wait after a 429, and slows down', async () => {
      await repo.reserveHostSlot('h.co.il', 100);
      await repo.reportHost('h.co.il', { kind: 'limited', retryAfterMs: 5000 }, 100);
      expect(await repo.reserveHostSlot('h.co.il', 100)).toBeGreaterThan(4500);
      expect(await db.siteHostSlot.findUnique({ where: { host: 'h.co.il' } })).toMatchObject({ intervalMs: 2000 });
    });

    it('speeds up after 20 good answers, down to the floor', async () => {
      await repo.reserveHostSlot('h.co.il', 600);
      for (let i = 0; i < 20; i += 1) await repo.reportHost('h.co.il', { kind: 'good' }, 600);
      expect(await db.siteHostSlot.findUnique({ where: { host: 'h.co.il' } })).toMatchObject({ intervalMs: 700, goodStreak: 0 });
      for (let i = 0; i < 20; i += 1) await repo.reportHost('h.co.il', { kind: 'good' }, 600);
      expect(await db.siteHostSlot.findUnique({ where: { host: 'h.co.il' } })).toMatchObject({ intervalMs: 600 });
    });

    it('starts again from one a second after an idle hour', async () => {
      await db.siteHostSlot.create({ data: { host: 'h.co.il', nextAt: minutesAgo(61), intervalMs: 8000 } });
      await repo.reserveHostSlot('h.co.il', 100);
      expect(await db.siteHostSlot.findUnique({ where: { host: 'h.co.il' } })).toMatchObject({ intervalMs: 1000 });
    });
  });

  it('knows who already got an email about an event', async () => {
    await db.member.create({ data: { id: `mem_${ws}`, workspaceId: ws, userId: USER, role: 'owner' } });
    expect(await new MemberRepository().listEmails(ws)).toEqual(['crawl@test.local']);

    const outbox = new NotificationOutboxRepository();
    await outbox.enqueue({
      type: 'system.notification', channel: 'email', workspaceId: ws,
      payload: { type: 'system.notification', to: 'a@x.co', data: { key: 'evt_1' } },
    });
    expect(await outbox.wasQueued(ws, 'a@x.co', 'evt_1')).toBe(true);
    expect(await outbox.wasQueued(ws, 'b@x.co', 'evt_1')).toBe(false);
    expect(await outbox.wasQueued(ws, 'a@x.co', 'evt_2')).toBe(false);
    expect(await outbox.wasQueued(await newWorkspace(), 'a@x.co', 'evt_1')).toBe(false);
  });

  describe('the analysis', () => {
    const addProfile = () => db.businessProfile.create({ data: { workspaceId: ws, name: 'עסק' } });
    beforeEach(addProfile);

    describe('of a workspace without a business profile', () => {
      beforeEach(() => db.businessProfile.deleteMany({ where: { workspaceId: ws } }));

      it('waits for the profile', async () => {
        const { id } = await source();
        const crawlId = await crawlAll(id, urls(1), 'h1');
        expect(await repo.claimAnalysis()).toBeNull();
        expect((await repo.getCrawl(ws, crawlId)).analysis).toBe('waiting_for_profile');
        expect((await repo.getSource(ws, id)).crawl?.analysis).toBe('waiting_for_profile');
        await addProfile();
        expect((await repo.getCrawl(ws, crawlId)).analysis).toBe('pending');
        expect((await repo.claimAnalysis())?.pages).toHaveLength(1);
      });

      it('covers unchanged pages that a newer crawl read meanwhile, once', async () => {
        const { id } = await source();
        await crawlAll(id, urls(2), 'h1');
        await crawlAll(id, urls(2), 'h1');
        const latest = await crawlAll(id, urls(2), 'h1');
        await addProfile();
        const analyzed: string[] = [];
        for (let job = await repo.claimAnalysis(); job; job = await repo.claimAnalysis()) {
          analyzed.push(...job.pages.map((page) => page.url));
          await repo.finishAnalysis(job, 'done');
        }
        expect(analyzed.sort()).toEqual(urls(2));
        expect((await repo.getCrawl(ws, latest)).analysis).toBe('done');
        const next = await crawlAll(id, urls(2), 'h1');
        expect((await repo.getCrawl(ws, next)).analysis).toBeNull();
      });
    });

    const expire = () => db.siteCrawl.updateMany({ data: { analysisClaimedAt: minutesAgo(5) } });

    it('gets only the pages that are new or changed, once', async () => {
      const { id } = await source();
      const first = await crawlAll(id, urls(2), 'h1');
      const job = await repo.claimAnalysis();
      expect(job).toMatchObject({ crawlId: first, workspaceId: ws, sourceId: id, attempt: 1 });
      expect(job?.pages.map((page) => page.url).sort()).toEqual(urls(2));
      expect(await repo.claimAnalysis()).toBeNull();
      if (!job) return;
      const [page] = await repo.analysisPages(ws, [job.pages[0].id]);
      expect(page).toEqual({ url: job.pages[0].url, title: 'T', text: 'טקסט', structuredData: [] });
      expect(await repo.analysisPages(await newWorkspace(), [job.pages[0].id])).toEqual([]);

      await repo.finishAnalysis(job, 'done');
      await repo.finishAnalysis(job, 'failed');
      expect((await repo.getCrawl(ws, first)).analysis).toBe('done');
      expect(await events('site_analysis.completed')).toBe(1);

      const second = await crawlAll(id, urls(2), 'h1');
      expect((await repo.getCrawl(ws, second)).analysis).toBeNull();
      expect(await repo.claimAnalysis()).toBeNull();
    });

    it('is tried again once after its instance stopped, and then fails', async () => {
      const { id } = await source();
      const crawlId = await crawlAll(id, urls(1), 'h1');
      const first = await repo.claimAnalysis();
      await expire();
      const second = await repo.claimAnalysis();
      expect(second?.attempt).toBe(2);
      // The first one woke up late.
      if (first) await repo.finishAnalysis(first, 'done');
      expect((await repo.getCrawl(ws, crawlId)).analysis).toBe('running');
      if (second) await repo.renewAnalysis(second);
      expect(await repo.claimAnalysis()).toBeNull();
      expect((await repo.getCrawl(ws, crawlId)).analysis).toBe('running');
      await expire();
      expect(await repo.claimAnalysis()).toBeNull();
      expect((await repo.getCrawl(ws, crawlId)).analysis).toBe('failed');
      expect(await events('site_analysis.completed')).toBe(1);
    });
  });

  describe('the schedule', () => {
    const at = new Date('2026-12-24T10:00:00Z');
    const lease = new Date('2026-12-24T10:15:00Z');
    const monthly = { every: 'monthly' as const, next: new Date('2027-01-24T10:00:00Z') };
    beforeEach(() => db.siteSource.updateMany({ data: { nextCrawlAt: null } }));

    it('gives a due source to one instance', async () => {
      const { id } = await source();
      const due = new Date('2026-12-24T09:00:00Z');
      await repo.setSchedule(ws, id, 'weekly', due);
      const claims = await Promise.all([repo.claimDueSource(at, lease), repo.claimDueSource(at, lease)]);
      expect(claims.filter(Boolean)).toEqual([{ workspaceId: ws, sourceId: id, baseUrl: BASE, kind: 'website', every: 'weekly', due }]);
      expect((await repo.getSource(ws, id)).nextCrawlAt).toBe(lease.toISOString());
    });

    it('keeps what the owner chose while the crawl was being started', async () => {
      const { id } = await source();
      await repo.setSchedule(ws, id, 'weekly', at);
      const claimed = await repo.claimDueSource(at, lease);
      if (!claimed) throw new Error('not claimed');
      await repo.moveSchedule(claimed, monthly.next);
      expect((await repo.getSource(ws, id)).nextCrawlAt).toBe(monthly.next.toISOString());
      await repo.setSchedule(ws, id, 'off', null);
      await repo.moveSchedule(claimed, monthly.next);
      expect(await repo.getSource(ws, id)).toMatchObject({ every: 'off', nextCrawlAt: null });
    });

    it('leaves alone what is off or not due', async () => {
      const { id } = await source();
      await repo.setSchedule(ws, id, 'weekly', lease);
      expect(await repo.claimDueSource(at, lease)).toBeNull();
      await repo.setSchedule(ws, id, 'off', null);
      expect(await repo.claimDueSource(at, lease)).toBeNull();
    });

    describe('the first crawl', () => {
      const request = (baseUrl = BASE) => repo.requestFirstCrawl({ workspaceId: ws, baseUrl, host: 's.co.il' }, at);
      const waiting = () => db.siteSource.findMany({ where: { workspaceId: ws, nextCrawlAt: { not: null } }, select: { baseUrl: true } });

      it('is due once, and asked for once', async () => {
        expect(await Promise.all([request(), request()])).toEqual(expect.arrayContaining([true, false]));
        const claimed = await repo.claimDueSource(at, lease);
        expect(claimed).toMatchObject({ workspaceId: ws, baseUrl: BASE, every: 'off' });
        if (!claimed) return;
        await start(claimed.sourceId, urls(1));
        await repo.moveSchedule(claimed, null);
        expect(await waiting()).toEqual([]);
        expect(await request()).toBe(false);
        expect(await repo.claimDueSource(at, lease)).toBeNull();
      });

      it('gives way to a crawl the owner started, also after it was canceled', async () => {
        await request();
        const { id } = await source();
        const crawl = await start(id, urls(1));
        expect(await waiting()).toEqual([]);
        await repo.cancel(ws, crawl.id);
        expect(await request()).toBe(false);
      });

      it('follows a corrected address', async () => {
        await request('https://typo.co.il/');
        expect(await request()).toBe(true);
        expect(await waiting()).toEqual([{ baseUrl: BASE }]);
      });

      it('leaves a schedule alone', async () => {
        const { id } = await source();
        await repo.setSchedule(ws, id, 'weekly', lease);
        expect(await request()).toBe(false);
        await start(id, urls(1));
        expect((await repo.getSource(ws, id)).nextCrawlAt).toBe(lease.toISOString());
      });
    });

    it('belongs to its workspace', async () => {
      const { id } = await source();
      await expect(repo.setSchedule(await newWorkspace(), id, 'off', null)).rejects.toBeInstanceOf(SiteCrawlNotFoundError);
    });

    it('never replaces a crawl that waits for the owner', async () => {
      const { id } = await source();
      const view = await start(id, urls(1));
      await prepare();
      await drain((job) => ({ page: collected(job.url) }));
      await repo.awaitApproval(await finish());
      const scheduled = { workspaceId: ws, sourceId: id, requestedBy: null, mode: 'merge' as const, urls: urls(1), scanners: 1, idempotencyKey: 's', quota: { limit: null, since } };
      await expect(repo.createCrawl(scheduled)).rejects.toBeInstanceOf(SiteCrawlActiveError);
      expect((await repo.getCrawl(ws, view.id)).status).toBe('awaiting_approval');
    });

    it('starts with the first published crawl, and never overrides the owner', async () => {
      const { id } = await source();
      const publish = async () => {
        const view = await start(id, urls(1));
        await prepare();
        await drain((job) => ({ page: collected(job.url) }));
        await finish();
        await repo.publish(ws, view.id, 'running', replaceAll, monthly);
      };
      await publish();
      expect(await repo.getSource(ws, id)).toMatchObject({ every: 'monthly', nextCrawlAt: monthly.next.toISOString() });
      await repo.setSchedule(ws, id, 'off', null);
      await publish();
      expect(await repo.getSource(ws, id)).toMatchObject({ every: 'off', nextCrawlAt: null });
    });
  });

  describe('the file export', () => {
    let exports: SiteExportRepository;
    let sourceId: string;
    beforeEach(async () => {
      exports = new SiteExportRepository(db);
      await db.siteExport.deleteMany();
      sourceId = (await source()).id;
      await crawlAll(sourceId, urls(2), 'h1');
    });
    const claim = async () => {
      const job = await exports.claimExport();
      if (!job) throw new Error('nothing to export');
      return job;
    };

    it('is requested by a published crawl, and given to one instance', async () => {
      const jobs = (await Promise.all([exports.claimExport(), exports.claimExport()])).filter((job) => job !== null);
      expect(jobs).toEqual([{ workspaceId: ws, sourceId, revision: 1, attempt: 1 }]);
      const first = await exports.exportPages(jobs[0], null, 1);
      const rest = await exports.exportPages(jobs[0], first[0].id, 10);
      expect([...first, ...rest].map((page) => page.url).sort()).toEqual(['https://s.co.il/p0', 'https://s.co.il/p1']);
      expect(first[0]).toMatchObject({ title: 'T', text: 'טקסט', language: 'he' });
      await exports.completeExport(jobs[0]);
      expect(await db.siteExport.count()).toBe(0);
    });

    it('runs again when the pages changed during the export', async () => {
      const job = await claim();
      const [page] = await exports.exportPages(job, null, 1);
      await repo.deletePage(ws, page.id);
      expect(await exports.claimExport()).toBeNull();
      await exports.completeExport(job);
      const again = await claim();
      expect(again.revision).toBe(2);
      expect(await exports.exportPages(again, null, 10)).toHaveLength(1);
    });

    it('waits longer after each failure', async () => {
      const job = await claim();
      await exports.retryExport(job);
      expect(await exports.claimExport()).toBeNull();
      await db.siteExport.updateMany({ data: { nextTryAt: new Date(0) } });
      expect((await claim()).attempt).toBe(2);
    });

    it('is taken over from an instance that stopped', async () => {
      await claim();
      await db.siteExport.updateMany({ data: { leasedUntil: new Date(0) } });
      expect((await claim()).attempt).toBe(2);
    });

    it('outlives the workspace, to remove its files', async () => {
      await exports.completeExport(await claim());
      await new AdminRepository().deleteWorkspace(ws);
      const job = await claim();
      expect(job).toMatchObject({ workspaceId: ws, sourceId });
      expect(await exports.exportPages(job, null, 10)).toEqual([]);
    });
  });
});
