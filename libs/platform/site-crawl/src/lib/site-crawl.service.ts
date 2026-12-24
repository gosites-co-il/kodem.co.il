import {
  siteCrawlPlan,
  type SiteCrawlEvery,
  type SiteCrawlMode,
  type SiteCrawlView,
  type SiteDiscoveryView,
  type SitePageDetail,
  type SitePagesView,
  type SiteSourceView,
  type UserId,
  type WorkspaceId,
} from '@kodem/contracts';
import { SiteCrawlRepository } from '@kodem/database';
import { isPublicHostname, safeFetch } from '@kodem/engines/discovery';
import { isSameSite, isSuggestedPage, normalizePageUrl, planPublish } from '@kodem/engines/site-crawl';
import { EntitlementsService } from '@kodem/platform/subscription';
import { UsageService } from '@kodem/platform/usage';
import {
  InvalidSiteUrlError,
  SiteCrawlModeNotAllowedError,
  SiteRightsNotConfirmedError,
  TooManyPagesError,
} from './errors';
import { discoverPages, type DiscoveryResult } from './site-discovery';
import { firstSchedule, nextCrawlAt } from './site-crawl-schedule';
import { SiteFetcher } from './site-fetcher';

/** Less than the 30 seconds after which the web app gives up, so a slow site still gives a partial list. */
const DISCOVERY_TIMEOUT_MS = 25_000;
/** A visitor-like pace: discovery is a handful of requests. */
const DISCOVERY_INTERVAL_MS = 500;

export interface SiteCrawlServiceDeps {
  repo?: SiteCrawlRepository;
  entitlements?: {
    resolve(workspaceId: WorkspaceId): Promise<{ planId: string }>;
    getLimit(workspaceId: WorkspaceId, metric: 'site_pages'): Promise<number | null>;
  };
  usage?: { period(workspaceId: WorkspaceId): Promise<{ start: Date; end: Date }> };
  discover?: (baseUrl: string, signal: AbortSignal) => Promise<DiscoveryResult>;
}

/** What an owner can do with the pages of their website. The crawling itself is SiteCrawlRunner's. */
export class SiteCrawlService {
  private readonly repo: SiteCrawlRepository;
  private readonly entitlements: NonNullable<SiteCrawlServiceDeps['entitlements']>;
  private readonly usage: NonNullable<SiteCrawlServiceDeps['usage']>;
  private readonly runDiscovery: NonNullable<SiteCrawlServiceDeps['discover']>;

  constructor(deps: SiteCrawlServiceDeps = {}) {
    const repo = deps.repo ?? new SiteCrawlRepository();
    this.repo = repo;
    this.entitlements = deps.entitlements ?? new EntitlementsService();
    this.usage = deps.usage ?? new UsageService();
    const fetcher = new SiteFetcher({
      fetch: safeFetch,
      minIntervalMs: DISCOVERY_INTERVAL_MS,
      reserveHostSlot: (host, interval) => repo.reserveHostSlot(host, interval),
      reportHost: (host, report, interval) => repo.reportHost(host, report, interval),
    });
    this.runDiscovery = deps.discover ?? ((baseUrl, signal) => discoverPages(baseUrl, fetcher, signal));
  }

  /** Lists the pages of the website. Stores no text and uses no quota. */
  async discover(workspaceId: WorkspaceId, websiteUrl: string): Promise<SiteDiscoveryView> {
    const baseUrl = new URL('/', publicPageUrl(websiteUrl)).href;
    const source = await this.repo.upsertSource({
      workspaceId,
      kind: 'website',
      baseUrl,
      host: new URL(baseUrl).hostname,
    });
    const [found, excluded] = await Promise.all([
      this.runDiscovery(baseUrl, AbortSignal.timeout(DISCOVERY_TIMEOUT_MS)),
      this.repo.excludedUrls(workspaceId, source.id),
    ]);
    const deletedUrls = new Set(excluded);
    return {
      source,
      complete: found.complete,
      pages: found.urls.map((page) => {
        const deleted = deletedUrls.has(page.url);
        return { ...page, deleted, suggested: !deleted && isSuggestedPage(page.url) };
      }),
    };
  }

  async addExternal(
    workspaceId: WorkspaceId,
    input: { url: string; rightsConfirmed: boolean },
  ): Promise<SiteSourceView> {
    if (input.rightsConfirmed !== true) throw new SiteRightsNotConfirmedError();
    const baseUrl = publicPageUrl(input.url);
    return this.repo.upsertSource({
      workspaceId,
      kind: 'external_page',
      baseUrl,
      host: new URL(baseUrl).hostname,
    });
  }

  /** Removes a source whose pages were never read. */
  deleteSource(workspaceId: WorkspaceId, sourceId: string): Promise<void> {
    return this.repo.deleteSource(workspaceId, sourceId);
  }

  /** Paid plans only; anyone can turn it off. */
  async setSchedule(workspaceId: WorkspaceId, sourceId: string, every: SiteCrawlEvery): Promise<SiteSourceView> {
    if (every !== 'off') {
      const { planId } = await this.entitlements.resolve(workspaceId);
      if (!siteCrawlPlan(planId).scheduled) throw new SiteCrawlModeNotAllowedError();
    }
    await this.repo.setSchedule(workspaceId, sourceId, every, nextCrawlAt(every, new Date()));
    return this.repo.getSource(workspaceId, sourceId);
  }

  async start(
    workspaceId: WorkspaceId,
    userId: UserId,
    input: { sourceId: string; urls: string[]; mode: SiteCrawlMode; idempotencyKey: string },
  ): Promise<SiteCrawlView> {
    const [source, { planId }] = await Promise.all([
      this.repo.getSource(workspaceId, input.sourceId),
      this.entitlements.resolve(workspaceId),
    ]);
    const plan = siteCrawlPlan(planId);
    if (input.mode === 'merge' && !plan.scheduled) throw new SiteCrawlModeNotAllowedError();

    const urls = [...new Set(input.urls.map((url) => urlOfSource(url, source)))];
    if (urls.length === 0) throw new InvalidSiteUrlError('');
    if (urls.length > plan.maxPages) throw new TooManyPagesError(plan.maxPages);

    const [limit, { start: since }] = await Promise.all([
      this.entitlements.getLimit(workspaceId, 'site_pages'),
      this.usage.period(workspaceId),
    ]);
    return this.repo.createCrawl({
      workspaceId,
      sourceId: source.id,
      requestedBy: userId,
      mode: input.mode,
      urls,
      scanners: plan.scanners,
      idempotencyKey: input.idempotencyKey,
      quota: { limit, since },
    });
  }

  /** Uses the pages of a crawl that waits because many of its pages failed. */
  async approve(workspaceId: WorkspaceId, crawlId: string): Promise<SiteCrawlView> {
    const schedule = await firstSchedule(this.entitlements, workspaceId, new Date());
    await this.repo.publish(workspaceId, crawlId, 'awaiting_approval', planPublish, schedule);
    return this.repo.getCrawl(workspaceId, crawlId);
  }

  async cancel(workspaceId: WorkspaceId, crawlId: string): Promise<SiteCrawlView> {
    await this.repo.cancel(workspaceId, crawlId);
    return this.repo.getCrawl(workspaceId, crawlId);
  }

  crawl(workspaceId: WorkspaceId, crawlId: string): Promise<SiteCrawlView> {
    return this.repo.getCrawl(workspaceId, crawlId);
  }

  async pages(workspaceId: WorkspaceId): Promise<SitePagesView> {
    const [list, { planId }, limit, { start }] = await Promise.all([
      this.repo.listPages(workspaceId),
      this.entitlements.resolve(workspaceId),
      this.entitlements.getLimit(workspaceId, 'site_pages'),
      this.usage.period(workspaceId),
    ]);
    const plan = siteCrawlPlan(planId);
    return {
      ...list,
      quota: { limit, used: await this.repo.pagesUsed(workspaceId, start) },
      canMerge: plan.scheduled,
      maxPagesPerCrawl: plan.maxPages,
    };
  }

  page(workspaceId: WorkspaceId, pageId: string): Promise<SitePageDetail | null> {
    return this.repo.getPage(workspaceId, pageId);
  }

  deletePage(workspaceId: WorkspaceId, pageId: string): Promise<void> {
    return this.repo.deletePage(workspaceId, pageId);
  }
}

/** Owners type addresses without a scheme. */
function publicPageUrl(raw: string): string {
  const value = raw.trim();
  const url = normalizePageUrl(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`);
  if (!url || !isPublicHostname(new URL(url).hostname)) throw new InvalidSiteUrlError(raw);
  return url;
}

function urlOfSource(raw: string, source: SiteSourceView): string {
  const url = normalizePageUrl(raw);
  const belongs = url && (source.kind === 'website' ? isSameSite(url, source.baseUrl) : url === source.baseUrl);
  if (!belongs) throw new InvalidSiteUrlError(raw);
  return url;
}
