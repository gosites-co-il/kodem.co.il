import type { PlanId } from './subscription';

/**
 * Site crawl: the pages of a business's website (and external pages it owns)
 * stored as versioned text. See docs/superpowers/specs/2026-12-24-site-crawl-design.md.
 */
export type SiteSourceKind = 'website' | 'external_page';

export type SiteCrawlStatus =
  | 'pending'
  | 'running'
  /** Too many pages failed: the owner decides whether to use the result. */
  | 'awaiting_approval'
  | 'done'
  | 'failed'
  | 'canceled';

/** 'replace' makes this crawl the whole active set; 'merge' adds to it. */
export type SiteCrawlMode = 'replace' | 'merge';

export type SitePageStatus =
  /** Collected by a crawl that is not published yet. */
  | 'staged'
  | 'active'
  | 'superseded'
  /** Verified as gone from the site. */
  | 'absent';

export type SitePageChange = 'new' | 'changed' | 'unchanged';

export type SiteFailureReason =
  | 'timeout'
  | 'server_error'
  | 'forbidden'
  | 'too_large'
  | 'empty'
  | 'blocked_address'
  | 'unsupported_type'
  | 'network'
  | 'not_found'
  | 'robots_disallowed'
  | 'rate_limited'
  | 'bot_challenge';

export type SiteCrawlErrorCode = 'no_pages_succeeded' | 'interrupted';

export type SiteCrawlEvery = 'off' | 'weekly' | 'monthly';

export type SiteAnalysisStatus = 'pending' | 'running' | 'done' | 'partial' | 'failed';

/** A crawled page as the content analysis reads it. */
export interface AnalysisPage {
  url: string;
  title: string | null;
  text: string;
  structuredData: Record<string, unknown>[];
}

/** An active page as it is written to a file. */
export interface ExportPage {
  id: string;
  url: string;
  title: string | null;
  text: string;
  language: string | null;
  fetchedAt: string;
}

export interface SitePageFailure {
  url: string;
  reason: SiteFailureReason;
}

/** Everything the publish decision needs, read inside the publish transaction. */
export interface PublishState {
  mode: SiteCrawlMode;
  active: { id: string; url: string; contentHash: string }[];
  staged: { id: string; url: string; contentHash: string }[];
  failures: SitePageFailure[];
  goneUrls: string[];
  excludedUrls: string[];
}

/** What happens to each page id. An id appears in one list at most. */
export interface PublishPlan {
  activate: { id: string; change: SitePageChange }[];
  /** Active versions whose page did not change. */
  keep: string[];
  supersede: string[];
  absent: string[];
  discard: string[];
  counts: { added: number; changed: number; unchanged: number; absent: number };
}

export interface SiteCrawlView {
  id: string;
  sourceId: string;
  status: SiteCrawlStatus;
  mode: SiteCrawlMode;
  total: number;
  processed: number;
  saved: number;
  failed: number;
  failures: SitePageFailure[];
  errorCode: SiteCrawlErrorCode | null;
  finishedAt: string | null;
  /** Started by the system and not by a member. */
  automatic: boolean;
  /** 'waiting_for_profile': the facts have nowhere to go until the business is approved. */
  analysis: SiteAnalysisStatus | 'waiting_for_profile' | null;
}

export interface SiteSourceView {
  id: string;
  kind: SiteSourceKind;
  baseUrl: string;
  host: string;
  lastCrawledAt: string | null;
  every: SiteCrawlEvery;
  /** With `every: 'off'`, the first crawl of a new customer's website, which starts by itself. */
  nextCrawlAt: string | null;
  /** The latest crawl, whatever its status. */
  crawl: SiteCrawlView | null;
}

export interface SitePageView {
  id: string;
  sourceId: string;
  url: string;
  title: string | null;
  status: 'active' | 'absent';
  /** Null unless the page comes from the latest published crawl. */
  change: SitePageChange | null;
  fetchedAt: string;
  contentLength: number;
  language: string | null;
}

export interface SitePageDetail extends SitePageView {
  text: string;
}

export interface SitePagesView {
  sources: SiteSourceView[];
  pages: SitePageView[];
  quota: { limit: number | null; used: number };
  canMerge: boolean;
  maxPagesPerCrawl: number;
}

/** 0: likely to describe the business. 1: any other page. 2: blog, news and legal pages. */
export type PagePriority = 0 | 1 | 2;

export interface DiscoveredPage {
  url: string;
  title?: string;
  /** Pages are selected by default in this order, as far as the plan allows. */
  priority: PagePriority;
  /** The owner deleted it before. */
  deleted: boolean;
}

export interface SiteDiscoveryView {
  source: SiteSourceView;
  pages: DiscoveredPage[];
  /** False when the list may miss pages. */
  complete: boolean;
}

export const SITE_CRAWL_LIMITS = {
  maxExternalSources: 5,
  successThreshold: 0.8,
  /** Superseded versions kept per page. */
  keptVersions: 5,
} as const;

export interface SiteCrawlPlan {
  /** Scanners working on one crawl, and its ceiling of requests per second. */
  scanners: number;
  maxPages: number;
  /** AI calls the content analysis of one crawl may make. */
  aiCalls: number;
  /** Paid plans: scheduled crawls and merge mode. */
  scheduled: boolean;
}

/** Temporary numbers, to be confirmed before release. */
const SITE_CRAWL_PLANS: ReadonlyMap<PlanId, SiteCrawlPlan> = new Map([
  ['beta', { scanners: 2, maxPages: 200, aiCalls: 3, scheduled: true }],
  ['starter', { scanners: 2, maxPages: 200, aiCalls: 3, scheduled: true }],
  ['growth', { scanners: 4, maxPages: 1000, aiCalls: 10, scheduled: true }],
  ['pro', { scanners: 6, maxPages: 5000, aiCalls: 20, scheduled: true }],
]);
const FREE_CRAWL_PLAN: SiteCrawlPlan = { scanners: 1, maxPages: 30, aiCalls: 1, scheduled: false };

/** Takes a resolved plan id; an unknown one gets Free's settings. */
export function siteCrawlPlan(planId: PlanId): SiteCrawlPlan {
  return SITE_CRAWL_PLANS.get(planId) ?? FREE_CRAWL_PLAN;
}
