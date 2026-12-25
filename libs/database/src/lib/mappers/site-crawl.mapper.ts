import type {
  SiteAnalysisStatus,
  SiteCrawlErrorCode,
  SiteCrawlEvery,
  SiteCrawlMode,
  SiteCrawlStatus,
  SiteCrawlView,
  SiteFailureReason,
  SitePageChange,
  SitePageFailure,
  SitePageView,
  SiteSourceKind,
  SiteSourceView,
} from '@kodem/contracts';
import type { Prisma } from '../client';

export function toStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function toFailures(value: unknown): SitePageFailure[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    const row = (item ?? {}) as Partial<Record<'url' | 'reason', unknown>>;
    return typeof row.url === 'string' && typeof row.reason === 'string'
      ? [{ url: row.url, reason: row.reason as SiteFailureReason }]
      : [];
  });
}

type SiteCrawlRow = Prisma.SiteCrawlGetPayload<object>;
type SiteSourceRow = Prisma.SiteSourceGetPayload<object>;

/** `live` holds the counts of a crawl that still has a queue. */
export function mapSiteCrawlRow(row: SiteCrawlRow, live?: { saved: number; failed: number }): SiteCrawlView {
  const saved = live?.saved ?? row.savedCount;
  const failed = live?.failed ?? row.failedCount;
  return {
    id: row.id,
    sourceId: row.sourceId,
    status: row.status as SiteCrawlStatus,
    mode: row.mode as SiteCrawlMode,
    total: toStringList(row.urls).length,
    processed: live ? saved + failed : row.processedCount,
    saved,
    failed,
    failures: toFailures(row.failures),
    errorCode: row.errorCode as SiteCrawlErrorCode | null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
    automatic: row.requestedBy === null,
    analysis: row.analysisStatus as SiteAnalysisStatus | null,
  };
}

export function mapSiteSourceRow(
  row: SiteSourceRow,
  crawl: SiteCrawlView | null,
  lastCrawledAt: Date | null,
): SiteSourceView {
  return {
    id: row.id,
    kind: row.kind as SiteSourceKind,
    baseUrl: row.baseUrl,
    host: row.host,
    lastCrawledAt: lastCrawledAt?.toISOString() ?? null,
    every: row.every as SiteCrawlEvery,
    nextCrawlAt: row.nextCrawlAt?.toISOString() ?? null,
    crawl,
  };
}

export const SITE_PAGE_FIELDS = {
  id: true,
  sourceId: true,
  crawlId: true,
  url: true,
  title: true,
  status: true,
  change: true,
  fetchedAt: true,
  contentLength: true,
  language: true,
} as const;

type SitePageRow = Prisma.SiteCrawlPageGetPayload<{ select: typeof SITE_PAGE_FIELDS }>;

export function mapSitePageRow(row: SitePageRow, latestPublishedCrawlId: string | null): SitePageView {
  const status = row.status === 'absent' ? 'absent' : 'active';
  return {
    id: row.id,
    sourceId: row.sourceId,
    url: row.url,
    title: row.title,
    status,
    change: status === 'active' && row.crawlId === latestPublishedCrawlId ? (row.change as SitePageChange | null) : null,
    fetchedAt: row.fetchedAt.toISOString(),
    contentLength: row.contentLength,
    language: row.language,
  };
}
