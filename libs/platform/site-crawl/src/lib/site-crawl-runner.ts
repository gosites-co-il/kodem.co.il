import { SiteCrawlRepository, SiteCrawlStateError, type CrawlJob, type UrlJob, type UrlResult } from '@kodem/database';
import { safeFetch } from '@kodem/engines/discovery';
import {
  EXTRACTION_VERSION,
  decideOutcome,
  extractPage,
  mergeCanonicalDuplicates,
  planPublish,
} from '@kodem/engines/site-crawl';
import { discoverPages, type DiscoveryResult } from './site-discovery';
import { SiteFetcher } from './site-fetcher';

const DISCOVERY_TIMEOUT_MS = 30_000;
const MAX_GONE_CHECKS = 50;
const RENEW_EVERY_MS = 30_000;

export interface SiteCrawlRunnerDeps {
  repo?: SiteCrawlRepository;
  createFetcher?: (minIntervalMs: number) => SiteFetcher;
  discover?: (baseUrl: string, fetcher: SiteFetcher, signal: AbortSignal) => Promise<DiscoveryResult>;
}

/**
 * Does the work of all crawls, one small unit at a time. Any number of runners,
 * on any number of instances, can work together: the database hands out the units.
 */
export class SiteCrawlRunner {
  private readonly repo: SiteCrawlRepository;
  private readonly discover: NonNullable<SiteCrawlRunnerDeps['discover']>;
  private readonly createFetcher: (minIntervalMs: number) => SiteFetcher;
  /** One per pace, to keep what was learned about each host. */
  private readonly fetchers = new Map<number, SiteFetcher>();

  constructor(deps: SiteCrawlRunnerDeps = {}) {
    const repo = deps.repo ?? new SiteCrawlRepository();
    this.repo = repo;
    this.discover = deps.discover ?? discoverPages;
    this.createFetcher =
      deps.createFetcher ??
      ((minIntervalMs) =>
        new SiteFetcher({
          fetch: safeFetch,
          minIntervalMs,
          reserveHostSlot: (host, interval) => repo.reserveHostSlot(host, interval),
          reportHost: (host, report, interval) => repo.reportHost(host, report, interval),
        }));
  }

  /** One unit of work. False when there was none. */
  async step(shutdown: AbortSignal): Promise<boolean> {
    if (shutdown.aborted) return false;
    const finishing = await this.repo.claimFinish();
    if (finishing) {
      await this.finish(finishing);
      return true;
    }
    const preparing = await this.repo.claimPreparation();
    if (preparing) {
      await this.prepare(preparing, shutdown);
      return true;
    }
    const url = await this.repo.claimUrl();
    if (!url) return false;
    await this.read(url, shutdown);
    return true;
  }

  private async prepare(job: CrawlJob, shutdown: AbortSignal): Promise<void> {
    if (job.kind === 'external_page') {
      await this.repo.queueUrls(job, { goneChecks: [], discoveryComplete: false, discoveredCount: 0 });
      return;
    }
    const signal = AbortSignal.any([shutdown, AbortSignal.timeout(DISCOVERY_TIMEOUT_MS)]);
    const found = await this.discover(job.baseUrl, this.fetcherFor(job), signal);
    // Its lease runs out and another instance prepares it.
    if (shutdown.aborted) return;

    let goneChecks: string[] = [];
    if (found.complete) {
      const known = new Set([...found.urls.map((page) => page.url), ...job.urls]);
      goneChecks = (await this.repo.activeUrls(job)).filter((url) => !known.has(url)).slice(0, MAX_GONE_CHECKS);
    }
    await this.repo.queueUrls(job, {
      goneChecks,
      discoveryComplete: found.complete,
      discoveredCount: found.urls.length,
    });
  }

  private async read(job: UrlJob, shutdown: AbortSignal): Promise<void> {
    const renewal = setInterval(() => void this.repo.renewUrl(job).catch(() => undefined), RENEW_EVERY_MS);
    let result: UrlResult;
    try {
      const fetched = await this.fetcherFor(job.crawl).fetchPage(job.url, shutdown);
      if (job.kind === 'gone_check') result = { gone: fetched.ok === false && fetched.reason === 'not_found' };
      else if (fetched.ok === false) result = { failure: fetched.reason };
      else result = collect(job.url, fetched);
    } catch (error) {
      if (!shutdown.aborted) throw error;
      await this.repo.releaseUrl(job);
      return;
    } finally {
      clearInterval(renewal);
    }
    await this.repo.completeUrl(job, result);
  }

  private async finish(job: CrawlJob): Promise<void> {
    try {
      const staged = await this.repo.stagedPages(job);
      const kept = new Set(mergeCanonicalDuplicates(staged));
      const settled = await this.repo.settle(job, {
        duplicateIds: staged.filter((page) => !kept.has(page)).map((page) => page.id),
      });
      const outcome = decideOutcome({ mode: job.mode, ...settled });
      if (outcome === 'publish') await this.repo.publish(job.workspaceId, job.id, 'running', planPublish);
      else if (outcome === 'await_approval') await this.repo.awaitApproval(job);
      else await this.repo.fail(job, 'no_pages_succeeded');
    } catch (error) {
      // The owner canceled it meanwhile.
      if (!(error instanceof SiteCrawlStateError)) throw error;
    }
  }

  private fetcherFor(job: CrawlJob): SiteFetcher {
    const minIntervalMs = Math.round(1000 / job.scanners);
    let fetcher = this.fetchers.get(minIntervalMs);
    if (!fetcher) {
      fetcher = this.createFetcher(minIntervalMs);
      this.fetchers.set(minIntervalMs, fetcher);
    }
    return fetcher;
  }
}

/** The page keeps the address the owner chose, wherever it redirects. */
function collect(url: string, fetched: { url: string; status: number; body: string }): UrlResult {
  const page = extractPage(fetched.body, fetched.url);
  if (!page.text) return { failure: 'empty' };
  return {
    page: {
      url,
      canonicalUrl: page.canonicalUrl,
      title: page.title,
      text: page.text,
      contentHash: page.contentHash,
      httpStatus: fetched.status,
      extractionVersion: EXTRACTION_VERSION,
      language: page.language,
      structuredData: page.structuredData,
    },
  };
}
