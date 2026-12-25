import { siteCrawlPlan, type SiteCrawlEvery, type WorkspaceId } from '@kodem/contracts';
import {
  SiteCrawlActiveError,
  SiteQuotaExceededError,
  type DueSource,
  type FirstSchedule,
  type SiteCrawlRepository,
} from '@kodem/database';
import { byPriority, isSuggestedPage } from '@kodem/engines/site-crawl';
import type { DiscoveryResult } from './site-discovery';

const DAY_MS = 24 * 60 * 60_000;
/** Another instance tries again after this when the one that took the source stopped. */
const LEASE_MS = 15 * 60_000;
const DISCOVERY_TIMEOUT_MS = 30_000;
/** The rest waits for the next round, or for the owner to choose it. */
const MAX_NEW_PAGES = 20;

/** One calendar month keeps the day, or takes the last day of a shorter month. */
export function nextCrawlAt(every: SiteCrawlEvery, from: Date): Date | null {
  if (every === 'off') return null;
  if (every === 'weekly') return new Date(from.getTime() + 7 * DAY_MS);
  const next = new Date(from);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(from.getUTCDate(), lastDay));
  return next;
}

/** The active pages and business pages that appeared since the owner chose, business pages first when not all of them fit. */
export function scheduledUrls(input: {
  active: string[];
  discovered: string[];
  /** Pages the owner could already choose. Null when that is not known: then nothing is new. */
  known: string[] | null;
  excluded: string[];
  remaining: number;
  maxPages: number;
}): string[] {
  const excluded = new Set(input.excluded);
  const seen = new Set([...input.active, ...(input.known ?? input.discovered), ...excluded]);
  const fresh = input.discovered.filter((url) => !seen.has(url) && isSuggestedPage(url)).slice(0, MAX_NEW_PAGES);
  const urls = new Set([...input.active.filter((url) => !excluded.has(url)), ...fresh]);
  const business = [...urls].filter(isSuggestedPage);
  const others = [...urls].filter((url) => !isSuggestedPage(url));
  return [...business, ...others].slice(0, Math.max(0, Math.min(input.remaining, input.maxPages)));
}

/** As many pages as the plan allows, the most useful first. */
export function firstCrawlUrls(input: {
  baseUrl: string;
  discovered: string[];
  excluded: string[];
  remaining: number;
  maxPages: number;
}): string[] {
  // A site that shows no pages: trying its home page tells the owner why.
  const found = input.discovered.length ? input.discovered : [input.baseUrl];
  const excluded = new Set(input.excluded);
  return byPriority(found.filter((url) => !excluded.has(url))).slice(0, Math.max(0, Math.min(input.remaining, input.maxPages)));
}

export interface ScheduleEntitlements {
  resolve(workspaceId: WorkspaceId): Promise<{ planId: string }>;
  getLimit(workspaceId: WorkspaceId, metric: 'site_pages'): Promise<number | null>;
}

/** What a source gets with its first published crawl: monthly on paid plans. */
export async function firstSchedule(
  entitlements: Pick<ScheduleEntitlements, 'resolve'>,
  workspaceId: WorkspaceId,
  now: Date,
): Promise<FirstSchedule | null> {
  const { planId } = await entitlements.resolve(workspaceId);
  const next = siteCrawlPlan(planId).scheduled ? nextCrawlAt('monthly', now) : null;
  return next && { every: 'monthly', next };
}

/** Starts the crawls whose time came. */
export class SiteCrawlScheduler {
  constructor(
    private readonly deps: {
      repo: SiteCrawlRepository;
      entitlements: ScheduleEntitlements;
      usage: { period(workspaceId: WorkspaceId): Promise<{ start: Date; end: Date }> };
      discover: (baseUrl: string, signal: AbortSignal) => Promise<DiscoveryResult>;
    },
  ) {}

  firstSchedule(workspaceId: WorkspaceId, now = new Date()): Promise<FirstSchedule | null> {
    return firstSchedule(this.deps.entitlements, workspaceId, now);
  }

  /** Handles one due source. False when there was none. */
  async run(shutdown: AbortSignal, now = new Date()): Promise<boolean> {
    const source = await this.deps.repo.claimDueSource(now, new Date(now.getTime() + LEASE_MS));
    if (!source) return false;
    const next = await this.start(source, shutdown, now);
    if (!shutdown.aborted) await this.deps.repo.moveSchedule(source, next);
    return true;
  }

  /** Starts the crawl when it can, and says when to look at the source again. A first crawl gets one chance. */
  private async start(source: DueSource, shutdown: AbortSignal, now: Date): Promise<Date | null> {
    const { repo, entitlements, usage } = this.deps;
    const { workspaceId, sourceId } = source;
    const first = source.every === 'off';
    const regular = nextCrawlAt(source.every, now);

    const plan = siteCrawlPlan((await entitlements.resolve(workspaceId)).planId);
    if (!plan.scheduled && !first) return regular;

    const [period, limit] = await Promise.all([usage.period(workspaceId), entitlements.getLimit(workspaceId, 'site_pages')]);
    // Without a subscription the period ends now: wait a day at least.
    const nextPeriod = first ? null : new Date(Math.max(period.end.getTime(), now.getTime() + DAY_MS));
    const remaining = limit === null ? Infinity : limit - (await repo.pagesUsed(workspaceId, period.start));
    if (remaining <= 0) return nextPeriod;

    const [active, known, excluded, found] = await Promise.all([
      repo.activeUrls(source),
      repo.knownUrls(workspaceId, sourceId),
      repo.excludedUrls(workspaceId, sourceId),
      source.kind === 'website'
        ? this.deps.discover(source.baseUrl, AbortSignal.any([shutdown, AbortSignal.timeout(DISCOVERY_TIMEOUT_MS)]))
        : null,
    ]);
    if (shutdown.aborted) return now;
    const discovered = found?.urls.map((page) => page.url) ?? [];
    const { maxPages } = plan;
    const urls = first
      ? firstCrawlUrls({ baseUrl: source.baseUrl, discovered, excluded, remaining, maxPages })
      : scheduledUrls({ active, discovered, known, excluded, remaining, maxPages });
    if (urls.length === 0) return regular;

    try {
      await repo.createCrawl({
        workspaceId,
        sourceId,
        requestedBy: null,
        mode: 'merge',
        urls,
        scanners: plan.scanners,
        idempotencyKey: `scheduled:${sourceId}:${source.due.toISOString()}`,
        quota: { limit, since: period.start },
      });
    } catch (error) {
      if (error instanceof SiteQuotaExceededError) return nextPeriod;
      if (!(error instanceof SiteCrawlActiveError)) throw error;
    }
    return regular;
  }
}
