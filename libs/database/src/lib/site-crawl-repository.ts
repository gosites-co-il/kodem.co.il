import {
  SITE_CRAWL_LIMITS,
  createEvent,
  createId,
  type EventType,
  type PublishPlan,
  type PublishState,
  type AnalysisPage,
  type SiteAnalysisStatus,
  type SiteCrawlErrorCode,
  type SiteCrawlEvery,
  type SiteCrawlMode,
  type SiteCrawlView,
  type SiteFailureReason,
  type SitePageDetail,
  type SitePageFailure,
  type SitePageView,
  type SiteSourceKind,
  type SiteSourceView,
  type UserId,
  type WorkspaceId,
} from '@kodem/contracts';
import { requestExport } from './site-export-repository';
import { Prisma, PrismaClient, getPrismaClient } from './client';
import {
  SITE_PAGE_FIELDS,
  mapSiteCrawlRow,
  mapSitePageRow,
  mapSiteSourceRow,
  toFailures,
  toStringList,
} from './mappers/site-crawl.mapper';
import { PrismaEventStore } from './repositories';

export class SiteCrawlActiveError extends Error {
  constructor() {
    super('This source already has a crawl in progress');
    this.name = 'SiteCrawlActiveError';
  }
}

export class SiteQuotaExceededError extends Error {
  constructor(
    readonly limit: number,
    readonly used: number,
    readonly requested: number,
  ) {
    super(`Site page quota exceeded: ${used} of ${limit} used, ${requested} requested`);
    this.name = 'SiteQuotaExceededError';
  }
}

export class SiteSourceLimitError extends Error {
  constructor() {
    super(`A workspace can have ${SITE_CRAWL_LIMITS.maxExternalSources} external pages`);
    this.name = 'SiteSourceLimitError';
  }
}

export class SiteCrawlNotFoundError extends Error {
  constructor() {
    super('Site crawl, source or page not found');
    this.name = 'SiteCrawlNotFoundError';
  }
}

/** The crawl is not in a state that allows the change. */
export class SiteCrawlStateError extends Error {
  constructor(status: string) {
    super(`Not possible for a crawl that is ${status}`);
    this.name = 'SiteCrawlStateError';
  }
}

export interface CrawlJob {
  id: string;
  workspaceId: WorkspaceId;
  sourceId: string;
  baseUrl: string;
  kind: SiteSourceKind;
  mode: SiteCrawlMode;
  urls: string[];
  scanners: number;
}

export interface UrlJob {
  id: string;
  crawl: CrawlJob;
  url: string;
  /** 'unlisted' is a chosen active page that the site no longer lists. */
  kind: 'page' | 'unlisted' | 'gone_check';
  /** Identifies this claim: an answer from an older claim is ignored. */
  attempt: number;
}

export interface CollectedPage {
  url: string;
  canonicalUrl: string | null;
  title: string | null;
  text: string;
  contentHash: string;
  httpStatus: number;
  extractionVersion: number;
  language: string | null;
  structuredData: Record<string, unknown>[];
}

export type UrlResult = { page: CollectedPage } | { failure: SiteFailureReason } | { gone: boolean };

export interface SettledCrawl {
  succeeded: number;
  failures: SitePageFailure[];
  /** Pages verified as gone from the site. */
  gone: number;
  hasActivePages: boolean;
}

/** The new and changed pages of a published crawl, to turn into business facts. */
export interface AnalysisJob {
  crawlId: string;
  workspaceId: WorkspaceId;
  sourceId: string;
  attempt: number;
  pages: { id: string; url: string }[];
}

/** A source whose scheduled crawl is due. */
export interface DueSource {
  workspaceId: WorkspaceId;
  sourceId: string;
  baseUrl: string;
  kind: SiteSourceKind;
  every: SiteCrawlEvery;
  due: Date;
}

export interface FirstSchedule {
  every: SiteCrawlEvery;
  next: Date;
}

export type HostReport = { kind: 'good' } | { kind: 'slow' } | { kind: 'limited'; retryAfterMs: number };

type Tx = Prisma.TransactionClient;
type CrawlRow = Prisma.SiteCrawlGetPayload<object>;
type CrawlWithSource = Prisma.SiteCrawlGetPayload<{ include: { source: true } }>;

const LEASE_MINUTES = 2;
const MAX_CRAWL_MINUTES = 60;
const MAX_ATTEMPTS = 2;
const BLOCKED_LIMIT = 3;
/** A crawl holds thousands of rows at most; the default 5 s is short for a slow database. */
const TX = { maxWait: 10_000, timeout: 60_000 };

/** The database's own clock, in the zone-less UTC that Prisma stores. */
const NOW = Prisma.sql`(clock_timestamp() AT TIME ZONE 'UTC')`;
const LEASE_START = Prisma.sql`(${NOW} - make_interval(mins => ${LEASE_MINUTES}::int))`;

/**
 * Every change of a crawl, each in one transaction together with its event.
 * Rows are always locked in the same order: workspace, crawl, URL.
 */
export class SiteCrawlRepository {
  constructor(private readonly db: PrismaClient = getPrismaClient()) {}

  async upsertSource(input: {
    workspaceId: WorkspaceId;
    kind: SiteSourceKind;
    baseUrl: string;
    host: string;
  }): Promise<SiteSourceView> {
    return this.db.$transaction(async (tx) => {
      await lockWorkspace(tx, input.workspaceId);
      const { workspaceId, kind, baseUrl, host } = input;
      const existing = await tx.siteSource.findUnique({
        where: { workspaceId_kind_baseUrl: { workspaceId, kind, baseUrl } },
      });
      if (existing) return this.sourceView(tx, existing);
      if (kind === 'external_page') {
        const count = () => tx.siteSource.count({ where: { workspaceId, kind } });
        if ((await count()) >= SITE_CRAWL_LIMITS.maxExternalSources) {
          await removeUnread(tx, workspaceId);
          if ((await count()) >= SITE_CRAWL_LIMITS.maxExternalSources) throw new SiteSourceLimitError();
        }
      }
      const created = await tx.siteSource.create({
        data: { id: `ssrc_${crypto.randomUUID()}`, workspaceId, kind, baseUrl, host },
      });
      return mapSiteSourceRow(created, null, null);
    }, TX);
  }

  async getSource(workspaceId: WorkspaceId, sourceId: string): Promise<SiteSourceView> {
    const row = await this.db.siteSource.findFirst({ where: { id: sourceId, workspaceId } });
    if (!row) throw new SiteCrawlNotFoundError();
    return this.sourceView(this.db, row);
  }

  async excludedUrls(workspaceId: WorkspaceId, sourceId: string): Promise<string[]> {
    const row = await this.db.siteSource.findFirst({ where: { id: sourceId, workspaceId } });
    if (!row) throw new SiteCrawlNotFoundError();
    return toStringList(row.excludedUrls);
  }

  /** Removes a source that was never read. One with pages goes away with its pages. */
  async deleteSource(workspaceId: WorkspaceId, sourceId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await lockWorkspace(tx, workspaceId);
      const source = await tx.siteSource.findFirst({ where: { id: sourceId, workspaceId } });
      if (!source) throw new SiteCrawlNotFoundError();
      const { count } = await tx.siteSource.deleteMany({ where: { id: sourceId, workspaceId, ...UNREAD } });
      if (count === 0) throw new SiteCrawlStateError('in use');
      await saveEvent(tx, workspaceId, 'setup.site_source.deleted', { sourceId });
    }, TX);
  }

  /** The pages the website had when the owner last chose. Null before the first crawl. */
  async knownUrls(workspaceId: WorkspaceId, sourceId: string): Promise<string[] | null> {
    const row = await this.db.siteKnownUrls.findFirst({ where: { sourceId, workspaceId } });
    return row && toStringList(row.urls);
  }

  async setSchedule(
    workspaceId: WorkspaceId,
    sourceId: string,
    every: SiteCrawlEvery,
    next: Date | null,
  ): Promise<void> {
    const { count } = await this.db.siteSource.updateMany({
      where: { id: sourceId, workspaceId },
      data: { every, nextCrawlAt: next },
    });
    if (count === 0) throw new SiteCrawlNotFoundError();
  }

  /**
   * Asks for one crawl of the workspace's website, without a schedule: `every` stays 'off'.
   * False when this address was already crawled, asked for or scheduled.
   */
  async requestFirstCrawl(
    input: { workspaceId: WorkspaceId; baseUrl: string; host: string },
    at: Date,
  ): Promise<boolean> {
    const { workspaceId, baseUrl, host } = input;
    const kind: SiteSourceKind = 'website';
    return this.db.$transaction(async (tx) => {
      await lockWorkspace(tx, workspaceId);
      // The owner corrected the address before the crawl of the old one started.
      await tx.siteSource.updateMany({
        where: { workspaceId, kind, every: 'off', baseUrl: { not: baseUrl }, nextCrawlAt: { not: null } },
        data: { nextCrawlAt: null },
      });
      const source = await tx.siteSource.upsert({
        where: { workspaceId_kind_baseUrl: { workspaceId, kind, baseUrl } },
        update: {},
        create: { id: `ssrc_${crypto.randomUUID()}`, workspaceId, kind, baseUrl, host },
      });
      const { count } = await tx.siteSource.updateMany({
        where: { id: source.id, workspaceId, every: 'off', nextCrawlAt: null, crawls: { none: {} } },
        data: { nextCrawlAt: at },
      });
      return count > 0;
    }, TX);
  }

  /** Takes a source whose time came, and hides it from other instances until `lease`. */
  async claimDueSource(now: Date, lease: Date): Promise<DueSource | null> {
    return this.db.$transaction(async (tx) => {
      const [found] = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "SiteSource" WHERE "nextCrawlAt" <= ${now}
        ORDER BY "nextCrawlAt" LIMIT 1 FOR UPDATE SKIP LOCKED`;
      if (!found) return null;
      const row = await tx.siteSource.findUniqueOrThrow({ where: { id: found.id } });
      await tx.siteSource.update({ where: { id: row.id }, data: { nextCrawlAt: lease } });
      return {
        workspaceId: row.workspaceId as WorkspaceId,
        sourceId: row.id,
        baseUrl: row.baseUrl,
        kind: row.kind as SiteSourceKind,
        every: row.every as SiteCrawlEvery,
        due: row.nextCrawlAt ?? now,
      };
    }, TX);
  }

  /** The next round of a claimed source, unless the owner changed its schedule meanwhile. */
  async moveSchedule({ workspaceId, sourceId, every }: DueSource, next: Date | null): Promise<void> {
    await this.db.siteSource.updateMany({ where: { id: sourceId, workspaceId, every }, data: { nextCrawlAt: next } });
  }

  async createCrawl(input: {
    workspaceId: WorkspaceId;
    sourceId: string;
    /** Null for a scheduled crawl. */
    requestedBy: UserId | null;
    mode: SiteCrawlMode;
    urls: string[];
    scanners: number;
    idempotencyKey: string;
    quota: { limit: number | null; since: Date };
  }): Promise<SiteCrawlView> {
    const { workspaceId, sourceId, idempotencyKey, urls, quota } = input;
    return this.db.$transaction(async (tx) => {
      await lockWorkspace(tx, workspaceId);
      const source = await tx.siteSource.findFirst({ where: { id: sourceId, workspaceId } });
      if (!source) throw new SiteCrawlNotFoundError();

      const repeated = await tx.siteCrawl.findUnique({
        where: { workspaceId_idempotencyKey: { workspaceId, idempotencyKey } },
      });
      if (repeated) return this.crawlView(tx, repeated);

      const open = await tx.siteCrawl.findFirst({
        where: { workspaceId, sourceId, status: { in: ['pending', 'running', 'awaiting_approval'] } },
      });
      // A scheduled crawl never replaces one that waits for the owner's decision.
      if (open && (open.status !== 'awaiting_approval' || input.requestedBy === null)) throw new SiteCrawlActiveError();

      const used = await pagesUsed(tx, workspaceId, quota.since);
      if (quota.limit !== null && used + urls.length > quota.limit) {
        throw new SiteQuotaExceededError(quota.limit, used, urls.length);
      }
      if (open) await this.close(tx, await lockCrawl(tx, open.id), 'canceled');

      const chosen = new Set(urls);
      const excluded = toStringList(source.excludedUrls);
      if (excluded.some((url) => chosen.has(url))) {
        await tx.siteSource.update({
          where: { id: sourceId },
          data: { excludedUrls: excluded.filter((url) => !chosen.has(url)) },
        });
      }

      const row = await tx.siteCrawl.create({
        data: {
          id: `scrl_${crypto.randomUUID()}`,
          workspaceId,
          sourceId,
          requestedBy: input.requestedBy,
          mode: input.mode,
          urls,
          scanners: input.scanners,
          idempotencyKey,
          quotaReserved: urls.length,
        },
      });
      // No need for the automatic first crawl any more.
      await tx.siteSource.updateMany({
        where: { id: sourceId, workspaceId, every: 'off', nextCrawlAt: { not: null } },
        data: { nextCrawlAt: null },
      });
      await saveEvent(tx, workspaceId, 'setup.site_crawl.started', {
        crawlId: row.id,
        sourceId,
        mode: input.mode,
        pages: urls.length,
      });
      return mapSiteCrawlRow(row);
    }, TX);
  }

  /** The oldest crawl that has not listed its pages yet. */
  async claimPreparation(): Promise<CrawlJob | null> {
    return this.claimPhase(
      Prisma.sql`"status" = 'pending' OR ("status" = 'running' AND "phase" = 'preparing' AND "claimedAt" < ${LEASE_START})`,
      'preparing',
    );
  }

  async activeUrls(job: Pick<CrawlJob, 'workspaceId' | 'sourceId'>): Promise<string[]> {
    const rows = await this.db.siteCrawlPage.findMany({
      where: { workspaceId: job.workspaceId, sourceId: job.sourceId, status: 'active' },
      select: { url: true },
    });
    return rows.map((row) => row.url);
  }

  async queueUrls(
    job: CrawlJob,
    input: {
      goneChecks: string[];
      /** Chosen active pages that the site no longer lists. */
      unlisted: string[];
      discoveryComplete: boolean;
      discoveredUrls: string[];
    },
  ): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const crawl = await findLockedCrawl(tx, job.workspaceId, job.id);
      if (crawl?.status !== 'running' || crawl.phase !== 'preparing') return;
      const chosen = new Set(job.urls);
      const unlisted = new Set(input.unlisted);
      const queue = [
        ...job.urls.map((url) => ({ url, kind: unlisted.has(url) ? 'unlisted' : 'page' })),
        ...input.goneChecks.filter((url) => !chosen.has(url)).map((url) => ({ url, kind: 'gone_check' })),
      ];
      await tx.siteCrawlUrl.createMany({
        // The id carries the order of the queue.
        data: queue.map((item, index) => ({
          ...item,
          id: `surl_${job.id}_${String(index).padStart(5, '0')}`,
          workspaceId: job.workspaceId,
          crawlId: job.id,
        })),
        skipDuplicates: true,
      });
      if (job.kind === 'website') await rememberUrls(tx, crawl, input.discoveredUrls);
      await tx.siteCrawl.update({
        where: { id: job.id },
        data: {
          phase: 'fetching',
          attempts: 0,
          claimedAt: null,
          discoveryComplete: input.discoveryComplete,
          discoveredCount: input.discoveredUrls.length,
        },
      });
    }, TX);
  }

  /** The next address to read, from the crawl that has waited longest. */
  async claimUrl(): Promise<UrlJob | null> {
    // Another instance may fill the crawl we picked while we wait for its row: pick again.
    for (let round = 0; round < 10; round += 1) {
      const result = await this.db.$transaction((tx) => this.tryClaimUrl(tx), TX);
      if (result !== 'retry') return result;
    }
    return null;
  }

  private async tryClaimUrl(tx: Tx): Promise<UrlJob | null | 'retry'> {
    const [candidate] = await tx.$queryRaw<{ id: string }[]>`
      SELECT c."id" FROM "SiteCrawl" c
      WHERE c."status" = 'running' AND c."phase" = 'fetching'
        AND (c."resumeAt" IS NULL OR c."resumeAt" <= ${NOW})
        AND EXISTS (
          SELECT 1 FROM "SiteCrawlUrl" u WHERE u."crawlId" = c."id"
            AND (u."status" = 'queued' OR (u."status" = 'claimed' AND u."claimedAt" < ${LEASE_START})))
        AND (
          SELECT count(*) FROM "SiteCrawlUrl" u WHERE u."crawlId" = c."id"
            AND u."status" = 'claimed' AND u."claimedAt" >= ${LEASE_START}) < c."scanners"
      ORDER BY c."lastServedAt" NULLS FIRST, c."createdAt"
      LIMIT 1`;
    if (!candidate) return null;

    const crawl = await lockCrawl(tx, candidate.id).catch(() => null);
    if (crawl?.status !== 'running' || crawl.phase !== 'fetching') return 'retry';

    await tx.$executeRaw`
      UPDATE "SiteCrawlUrl" SET "status" = 'failed', "reason" = 'timeout', "updatedAt" = ${NOW}
      WHERE "crawlId" = ${crawl.id} AND "status" = 'claimed'
        AND "claimedAt" < ${LEASE_START} AND "attempts" >= ${MAX_ATTEMPTS}`;
    const [url] = await tx.$queryRaw<{ id: string; url: string; kind: string; attempts: number }[]>`
      UPDATE "SiteCrawlUrl"
      SET "status" = 'claimed', "claimedAt" = ${NOW}, "attempts" = "attempts" + 1, "updatedAt" = ${NOW}
      WHERE "id" = (
        SELECT u."id" FROM "SiteCrawlUrl" u
        WHERE u."crawlId" = ${crawl.id}
          AND (u."status" = 'queued' OR (u."status" = 'claimed' AND u."claimedAt" < ${LEASE_START}))
          AND (
            SELECT count(*) FROM "SiteCrawlUrl" b WHERE b."crawlId" = ${crawl.id}
              AND b."status" = 'claimed' AND b."claimedAt" >= ${LEASE_START}) < ${crawl.scanners}
        ORDER BY u."id" LIMIT 1)
      RETURNING "id", "url", "kind", "attempts"`;
    if (!url) return 'retry';

    await tx.$executeRaw`UPDATE "SiteCrawl" SET "lastServedAt" = ${NOW} WHERE "id" = ${crawl.id}`;
    return {
      id: url.id,
      crawl: toJob(crawl),
      url: url.url,
      kind: url.kind as UrlJob['kind'],
      attempt: url.attempts,
    };
  }

  /** For a scanner that waits for its turn longer than the lease. */
  async renewUrl(job: UrlJob): Promise<void> {
    await this.db.$executeRaw`
      UPDATE "SiteCrawlUrl" SET "claimedAt" = ${NOW}
      WHERE "id" = ${job.id} AND "workspaceId" = ${job.crawl.workspaceId}
        AND "status" = 'claimed' AND "attempts" = ${job.attempt}`;
  }

  /** Puts a URL back without counting an attempt, for shutdown. */
  async releaseUrl(job: UrlJob): Promise<void> {
    await this.db.siteCrawlUrl.updateMany({
      where: claimOf(job),
      data: { status: 'queued', claimedAt: null, attempts: { decrement: 1 } },
    });
  }

  /** Puts a URL back, and leaves its crawl alone until the site may be read again. */
  async postponeUrl(job: UrlJob, waitMs: number): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const crawl = await findLockedCrawl(tx, job.crawl.workspaceId, job.crawl.id);
      if (crawl?.status !== 'running' || crawl.phase !== 'fetching') return;
      const { count } = await tx.siteCrawlUrl.updateMany({
        where: claimOf(job),
        data: { status: 'queued', claimedAt: null, attempts: { decrement: 1 } },
      });
      if (count === 0) return;
      await tx.$executeRaw`
        UPDATE "SiteCrawl" SET "resumeAt" = ${NOW} + ${Math.round(waitMs)}::float8 * interval '1 millisecond'
        WHERE "id" = ${crawl.id}`;
    }, TX);
  }

  async completeUrl(job: UrlJob, result: UrlResult): Promise<void> {
    const { workspaceId, id: crawlId, sourceId } = job.crawl;
    await this.db.$transaction(async (tx) => {
      const crawl = await findLockedCrawl(tx, workspaceId, crawlId);
      if (crawl?.status !== 'running' || crawl.phase !== 'fetching') return;

      const status = 'failure' in result ? 'failed' : 'gone' in result && result.gone ? 'gone' : 'done';
      const reason = 'failure' in result ? result.failure : null;
      const finished = await tx.siteCrawlUrl.updateMany({
        where: claimOf(job),
        data: { status, reason, claimedAt: null },
      });
      if (finished.count === 0) return;

      if ('page' in result) {
        const { page } = result;
        const latest = await tx.siteCrawlPage.aggregate({
          where: { workspaceId, sourceId, url: page.url },
          _max: { version: true },
        });
        await tx.siteCrawlPage.create({
          data: {
            ...page,
            structuredData: page.structuredData as Prisma.InputJsonValue,
            id: `spag_${crypto.randomUUID()}`,
            workspaceId,
            sourceId,
            crawlId,
            version: (latest._max.version ?? 0) + 1,
            contentLength: page.text.length,
            fetchedAt: new Date(),
          },
        });
      }

      const blocked = reason === 'forbidden' || reason === 'bot_challenge';
      const blockedStreak = blocked ? crawl.blockedStreak + 1 : 0;
      if (blockedStreak !== crawl.blockedStreak) {
        await tx.siteCrawl.update({ where: { id: crawlId }, data: { blockedStreak } });
      }
      if (blockedStreak >= BLOCKED_LIMIT) {
        await tx.siteCrawlUrl.updateMany({
          where: { workspaceId, crawlId, status: 'queued' },
          data: { status: 'failed', reason },
        });
      }
    }, TX);
  }

  /** A crawl whose pages were all read, or whose time is up. */
  async claimFinish(): Promise<CrawlJob | null> {
    return this.claimPhase(
      Prisma.sql`"status" = 'running' AND (
        ("phase" = 'finishing' AND "claimedAt" < ${LEASE_START})
        OR ("phase" = 'fetching' AND (
          "startedAt" < ${NOW} - make_interval(mins => ${MAX_CRAWL_MINUTES}::int)
          OR NOT EXISTS (
            SELECT 1 FROM "SiteCrawlUrl" u
            WHERE u."crawlId" = "SiteCrawl"."id" AND u."status" IN ('queued', 'claimed')))))`,
      'finishing',
    );
  }

  async stagedPages(
    job: CrawlJob,
  ): Promise<{ id: string; url: string; canonicalUrl: string | null; contentHash: string }[]> {
    return this.db.siteCrawlPage.findMany({
      where: { workspaceId: job.workspaceId, crawlId: job.id, status: 'staged' },
      select: { id: true, url: true, canonicalUrl: true, contentHash: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  /** Charges the pages and empties the queue. Repeating it changes nothing. */
  async settle(job: CrawlJob, input: { duplicateIds: string[] }): Promise<SettledCrawl> {
    const { workspaceId, id: crawlId, sourceId } = job;
    return this.db.$transaction(async (tx) => {
      const locked = await findLockedCrawl(tx, workspaceId, crawlId);
      if (!locked) throw new SiteCrawlNotFoundError();
      if (locked.status !== 'running' || locked.phase !== 'finishing') throw new SiteCrawlStateError(locked.status);
      let crawl: CrawlRow = locked;
      if (crawl.quotaConsumed === null) {
        crawl = await charge(tx, crawl);
        const removed = await tx.siteCrawlPage.deleteMany({
          where: { workspaceId, crawlId, status: 'staged', id: { in: input.duplicateIds } },
        });
        crawl = await tx.siteCrawl.update({
          where: { id: crawlId },
          data: { savedCount: { decrement: removed.count } },
        });
      }
      const active = await tx.siteCrawlPage.findFirst({
        where: { workspaceId, sourceId, status: 'active' },
        select: { id: true },
      });
      return {
        succeeded: crawl.savedCount,
        failures: toFailures(crawl.failures),
        gone: toStringList(crawl.goneUrls).length,
        hasActivePages: active !== null,
      };
    }, TX);
  }

  /** Applies the engine's plan, or nothing at all. */
  async publish(
    workspaceId: WorkspaceId,
    crawlId: string,
    from: 'running' | 'awaiting_approval',
    plan: (state: PublishState) => PublishPlan,
    /** Set with the first published crawl of a source. */
    firstSchedule: FirstSchedule | null = null,
  ): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await lockWorkspace(tx, workspaceId);
      const crawl = await findLockedCrawl(tx, workspaceId, crawlId);
      if (!crawl) throw new SiteCrawlNotFoundError();
      if (crawl.status !== from) throw new SiteCrawlStateError(crawl.status);

      const { sourceId } = crawl;
      const select = { id: true, url: true, contentHash: true } as const;
      const result = plan({
        mode: crawl.mode as SiteCrawlMode,
        active: await tx.siteCrawlPage.findMany({ where: { workspaceId, sourceId, status: 'active' }, select }),
        staged: await tx.siteCrawlPage.findMany({ where: { workspaceId, crawlId, status: 'staged' }, select }),
        failures: toFailures(crawl.failures),
        goneUrls: toStringList(crawl.goneUrls),
        excludedUrls: toStringList(crawl.source.excludedUrls),
      });

      const inSource = (ids: string[]) => ({ workspaceId, sourceId, id: { in: ids } });
      await tx.siteCrawlPage.updateMany({ where: inSource(result.supersede), data: { status: 'superseded' } });
      await tx.siteCrawlPage.updateMany({ where: inSource(result.absent), data: { status: 'absent' } });
      if (result.keep.length) {
        // Same text, but the rest of what we read about the page may be newer.
        // A page whose analysis did not start yet stays new, so that this crawl's analysis covers it.
        await tx.$executeRaw`
          UPDATE "SiteCrawlPage" k
          SET "crawlId" = s."crawlId", "canonicalUrl" = s."canonicalUrl",
              "change" = CASE WHEN k."change" IN ('new', 'changed') AND EXISTS (
                SELECT 1 FROM "SiteCrawl" c WHERE c."id" = k."crawlId" AND c."analysisStatus" = 'pending')
                THEN k."change" ELSE 'unchanged' END,
              "language" = s."language", "structuredData" = s."structuredData",
              "extractionVersion" = s."extractionVersion", "fetchedAt" = s."fetchedAt", "updatedAt" = ${NOW}
          FROM "SiteCrawlPage" s
          WHERE k."workspaceId" = ${workspaceId} AND k."sourceId" = ${sourceId} AND k."id" = ANY(${result.keep})
            AND s."workspaceId" = ${workspaceId} AND s."crawlId" = ${crawlId}
            AND s."status" = 'staged' AND s."url" = k."url"`;
      }
      await tx.siteCrawlPage.deleteMany({ where: { ...inSource(result.discard), status: 'staged' } });
      for (const change of ['new', 'changed'] as const) {
        const ids = result.activate.filter((page) => page.change === change).map((page) => page.id);
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one transaction, one connection
        await tx.siteCrawlPage.updateMany({
          where: { ...inSource(ids), crawlId, status: 'staged' },
          data: { status: 'active', change },
        });
      }
      // A page that came back is no longer absent.
      await tx.$executeRaw`
        UPDATE "SiteCrawlPage" old SET "status" = 'superseded', "updatedAt" = ${NOW}
        WHERE old."workspaceId" = ${workspaceId} AND old."sourceId" = ${sourceId} AND old."status" = 'absent'
          AND EXISTS (
            SELECT 1 FROM "SiteCrawlPage" a
            WHERE a."sourceId" = ${sourceId} AND a."url" = old."url" AND a."status" = 'active')`;
      await tx.$executeRaw`
        DELETE FROM "SiteCrawlPage" WHERE "id" IN (
          SELECT "id" FROM (
            SELECT "id", row_number() OVER (PARTITION BY "url" ORDER BY "version" DESC) AS age
            FROM "SiteCrawlPage"
            WHERE "workspaceId" = ${workspaceId} AND "sourceId" = ${sourceId} AND "status" = 'superseded') versions
          WHERE age > ${SITE_CRAWL_LIMITS.keptVersions})`;

      if (firstSchedule && !(await tx.siteCrawl.findFirst({ where: { workspaceId, sourceId, status: 'done' } }))) {
        await tx.siteSource.updateMany({
          where: { id: sourceId, workspaceId, every: 'off' },
          data: { every: firstSchedule.every, nextCrawlAt: firstSchedule.next },
        });
      }
      const unanalyzed = await tx.siteCrawlPage.findFirst({
        where: { workspaceId, crawlId, status: 'active', change: { in: ['new', 'changed'] } },
        select: { id: true },
      });
      await tx.siteCrawl.update({
        where: { id: crawlId },
        data: {
          status: 'done',
          finishedAt: new Date(),
          analysisStatus: unanalyzed ? 'pending' : null,
        },
      });
      await requestExport(tx, workspaceId, [sourceId]);
      await saveEvent(tx, workspaceId, 'setup.site_crawl.completed', {
        crawlId,
        sourceId,
        mode: crawl.mode,
        scheduled: crawl.requestedBy === null,
        ...result.counts,
        failed: crawl.failedCount,
      });
    }, TX);
  }

  /** Takes a published crawl of a business with a profile for analysis; one whose instance stopped is tried once more. */
  async claimAnalysis(): Promise<AnalysisJob | null> {
    for (;;) {
      const job = await this.db.$transaction(async (tx) => {
        const [found] = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "SiteCrawl" c
          WHERE ("analysisStatus" = 'pending' AND EXISTS (
              SELECT 1 FROM "BusinessProfile" p WHERE p."workspaceId" = c."workspaceId"))
            OR ("analysisStatus" = 'running' AND "analysisClaimedAt" < ${LEASE_START})
          ORDER BY "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED`;
        if (!found) return null;
        const crawl = await tx.siteCrawl.findUniqueOrThrow({ where: { id: found.id } });
        const claimed: AnalysisJob = {
          crawlId: crawl.id,
          workspaceId: crawl.workspaceId as WorkspaceId,
          sourceId: crawl.sourceId,
          attempt: crawl.analysisAttempts,
          pages: [],
        };
        if (crawl.analysisAttempts >= MAX_ATTEMPTS) {
          await closeAnalysis(tx, claimed, 'failed');
          return 'failed' as const;
        }
        await tx.$executeRaw`
          UPDATE "SiteCrawl" SET "analysisStatus" = 'running', "analysisAttempts" = "analysisAttempts" + 1,
            "analysisClaimedAt" = ${NOW}, "updatedAt" = ${NOW}
          WHERE "id" = ${crawl.id}`;
        const pages = await tx.siteCrawlPage.findMany({
          where: {
            workspaceId: crawl.workspaceId,
            crawlId: crawl.id,
            status: 'active',
            change: { in: ['new', 'changed'] },
          },
          select: { id: true, url: true },
          orderBy: { url: 'asc' },
        });
        return { ...claimed, attempt: claimed.attempt + 1, pages };
      }, TX);
      if (job !== 'failed') return job;
    }
  }

  async renewAnalysis(job: AnalysisJob): Promise<void> {
    await this.db.$executeRaw`
      UPDATE "SiteCrawl" SET "analysisClaimedAt" = ${NOW}
      WHERE "id" = ${job.crawlId} AND "workspaceId" = ${job.workspaceId}
        AND "analysisStatus" = 'running' AND "analysisAttempts" = ${job.attempt}::int`;
  }

  async analysisPages(workspaceId: WorkspaceId, ids: string[]): Promise<AnalysisPage[]> {
    const rows = await this.db.siteCrawlPage.findMany({
      where: { workspaceId, id: { in: ids }, status: 'active' },
      select: { url: true, title: true, text: true, structuredData: true },
    });
    return rows.map((row) => ({ ...row, structuredData: toNodes(row.structuredData) }));
  }

  /** Does nothing when the analysis was taken over meanwhile. */
  async finishAnalysis(job: AnalysisJob, status: SiteAnalysisStatus): Promise<void> {
    await this.db.$transaction((tx) => closeAnalysis(tx, job, status), TX);
  }

  async awaitApproval(job: CrawlJob): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const crawl = await findLockedCrawl(tx, job.workspaceId, job.id);
      if (!crawl) throw new SiteCrawlNotFoundError();
      if (crawl.status !== 'running') throw new SiteCrawlStateError(crawl.status);
      await tx.siteCrawl.update({
        where: { id: job.id },
        data: { status: 'awaiting_approval', finishedAt: new Date() },
      });
      await saveEvent(tx, job.workspaceId, 'setup.site_crawl.awaiting_approval', {
        crawlId: job.id,
        sourceId: job.sourceId,
        saved: crawl.savedCount,
        failed: crawl.failedCount,
      });
    }, TX);
  }

  async fail(job: CrawlJob, code: SiteCrawlErrorCode): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const crawl = await findLockedCrawl(tx, job.workspaceId, job.id);
      if (!crawl) throw new SiteCrawlNotFoundError();
      if (crawl.status !== 'running') throw new SiteCrawlStateError(crawl.status);
      await this.close(tx, crawl, 'failed', code);
    }, TX);
  }

  async cancel(workspaceId: WorkspaceId, crawlId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await lockWorkspace(tx, workspaceId);
      const crawl = await findLockedCrawl(tx, workspaceId, crawlId);
      if (!crawl) throw new SiteCrawlNotFoundError();
      if (!['pending', 'running', 'awaiting_approval'].includes(crawl.status)) {
        throw new SiteCrawlStateError(crawl.status);
      }
      await this.close(tx, crawl, 'canceled');
    }, TX);
  }

  async getCrawl(workspaceId: WorkspaceId, crawlId: string): Promise<SiteCrawlView> {
    const row = await this.db.siteCrawl.findFirst({ where: { id: crawlId, workspaceId } });
    if (!row) throw new SiteCrawlNotFoundError();
    return this.crawlView(this.db, row);
  }

  async listPages(workspaceId: WorkspaceId): Promise<{ sources: SiteSourceView[]; pages: SitePageView[] }> {
    const [sources, published, rows] = await Promise.all([
      this.db.siteSource.findMany({ where: { workspaceId }, orderBy: [{ kind: 'desc' }, { createdAt: 'asc' }] }),
      this.db.siteCrawl.findMany({
        where: { workspaceId, status: 'done' },
        orderBy: { finishedAt: 'desc' },
        distinct: ['sourceId'],
        select: { id: true, sourceId: true },
      }),
      this.db.siteCrawlPage.findMany({
        where: { workspaceId, status: { in: ['active', 'absent'] } },
        select: SITE_PAGE_FIELDS,
        orderBy: { url: 'asc' },
      }),
    ]);
    const latest = new Map(published.map((crawl) => [crawl.sourceId, crawl.id]));
    return {
      sources: await Promise.all(sources.map((source) => this.sourceView(this.db, source))),
      pages: rows.map((row) => mapSitePageRow(row, latest.get(row.sourceId) ?? null)),
    };
  }

  async getPage(workspaceId: WorkspaceId, pageId: string): Promise<SitePageDetail | null> {
    const row = await this.db.siteCrawlPage.findFirst({
      where: { id: pageId, workspaceId, status: { in: ['active', 'absent'] } },
      select: { ...SITE_PAGE_FIELDS, text: true },
    });
    if (!row) return null;
    const latest = await this.db.siteCrawl.findFirst({
      where: { workspaceId, sourceId: row.sourceId, status: 'done' },
      orderBy: { finishedAt: 'desc' },
      select: { id: true },
    });
    return { ...mapSitePageRow(row, latest?.id ?? null), text: row.text };
  }

  /** Deletes every version of the page, and keeps it out of future crawls. */
  async deletePage(workspaceId: WorkspaceId, pageId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await lockWorkspace(tx, workspaceId);
      const page = await tx.siteCrawlPage.findFirst({
        where: { id: pageId, workspaceId },
        include: { source: true },
      });
      if (!page) throw new SiteCrawlNotFoundError();
      const { source, url } = page;
      // Before the source itself: a scanner locks its crawl first and then refers to the source.
      await tx.$queryRaw`SELECT "id" FROM "SiteCrawl" WHERE "sourceId" = ${source.id} ORDER BY "id" FOR UPDATE`;
      const deleted = await tx.siteCrawlPage.deleteMany({ where: { workspaceId, sourceId: source.id, url } });
      await requestExport(tx, workspaceId, [source.id]);
      if (source.kind === 'external_page') {
        await tx.siteSource.delete({ where: { id: source.id } });
      } else {
        const excluded = new Set([...toStringList(source.excludedUrls), url]);
        await tx.siteSource.update({ where: { id: source.id }, data: { excludedUrls: [...excluded] } });
      }
      await saveEvent(tx, workspaceId, 'setup.site_page.deleted', { sourceId: source.id, versions: deleted.count });
    }, TX);
  }

  /** Charged since `since`, plus what open crawls reserved. */
  async pagesUsed(workspaceId: WorkspaceId, since: Date): Promise<number> {
    return pagesUsed(this.db, workspaceId, since);
  }

  /**
   * Takes the next turn to call a host and returns how long to wait for it, in
   * milliseconds. All instances share the row, so adding instances or addresses
   * never raises the pace of a site. A turn further away than `maxWaitMs` is not taken.
   */
  async reserveHostSlot(host: string, minIntervalMs: number, maxWaitMs = Infinity): Promise<number> {
    const min = Math.round(minIntervalMs);
    const near = Number.isFinite(maxWaitMs)
      ? Prisma.sql`WHERE slot."nextAt" <= ${NOW} + ${Math.round(maxWaitMs)}::float8 * interval '1 millisecond'`
      : Prisma.empty;
    const [row] = await this.db.$queryRaw<{ waitMs: number }[]>`
      INSERT INTO "SiteHostSlot" AS slot ("host", "nextAt", "intervalMs", "goodStreak", "createdAt", "updatedAt")
      VALUES (${host}, ${NOW} + GREATEST(1000, ${min}::int) * interval '1 millisecond', 1000, 0, ${NOW}, ${NOW})
      ON CONFLICT ("host") DO UPDATE SET
        "intervalMs" = CASE WHEN slot."nextAt" < ${NOW} - interval '1 hour' THEN 1000 ELSE slot."intervalMs" END,
        "goodStreak" = CASE WHEN slot."nextAt" < ${NOW} - interval '1 hour' THEN 0 ELSE slot."goodStreak" END,
        "nextAt" = GREATEST(slot."nextAt", ${NOW}) + GREATEST(
          CASE WHEN slot."nextAt" < ${NOW} - interval '1 hour' THEN 1000 ELSE slot."intervalMs" END,
          ${min}::int) * interval '1 millisecond',
        "updatedAt" = ${NOW}
      ${near}
      RETURNING (EXTRACT(EPOCH FROM ("nextAt" - ${NOW})) * 1000 - GREATEST("intervalMs", ${min}::int))::float8 AS "waitMs"`;
    if (!row) {
      const [taken] = await this.db.$queryRaw<{ waitMs: number }[]>`
        SELECT (EXTRACT(EPOCH FROM ("nextAt" - ${NOW})) * 1000)::float8 AS "waitMs" FROM "SiteHostSlot" WHERE "host" = ${host}`;
      return Math.max(maxWaitMs + 1, Math.round(taken?.waitMs ?? 0));
    }
    return Math.max(0, Math.round(row.waitMs));
  }

  /** Adjusts the pace to how the host answered. */
  async reportHost(host: string, result: HostReport, minIntervalMs: number): Promise<void> {
    const min = Math.round(minIntervalMs);
    if (result.kind === 'good') {
      await this.db.$executeRaw`
        UPDATE "SiteHostSlot" SET
          "intervalMs" = CASE WHEN "goodStreak" >= 19
            THEN LEAST("intervalMs", GREATEST(${min}::int, round("intervalMs" * 0.7)::int)) ELSE "intervalMs" END,
          "goodStreak" = CASE WHEN "goodStreak" >= 19 THEN 0 ELSE "goodStreak" + 1 END,
          "updatedAt" = ${NOW}
        WHERE "host" = ${host}`;
      return;
    }
    const retryAfterMs = result.kind === 'limited' ? Math.round(result.retryAfterMs) : 0;
    await this.db.$executeRaw`
      UPDATE "SiteHostSlot" SET
        "intervalMs" = GREATEST("intervalMs", LEAST(10000, "intervalMs" * 2)),
        "goodStreak" = 0,
        "nextAt" = GREATEST("nextAt", ${NOW} + ${retryAfterMs}::int * interval '1 millisecond'),
        "updatedAt" = ${NOW}
      WHERE "host" = ${host}`;
  }

  /** Takes a crawl into a phase for a lease; one that was taken twice before is failed. */
  private async claimPhase(where: Prisma.Sql, phase: 'preparing' | 'finishing'): Promise<CrawlJob | null> {
    for (;;) {
      const job = await this.db.$transaction(async (tx) => {
        const [found] = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "SiteCrawl" WHERE ${where}
          ORDER BY "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED`;
        if (!found) return null;
        const crawl = await tx.siteCrawl.findUniqueOrThrow({ where: { id: found.id }, include: { source: true } });
        const attempts = crawl.phase === phase ? crawl.attempts : 0;
        if (attempts >= MAX_ATTEMPTS) {
          await this.close(tx, crawl, 'failed', 'interrupted');
          return 'failed' as const;
        }
        if (phase === 'finishing') {
          await tx.siteCrawlUrl.updateMany({
            where: { crawlId: crawl.id, workspaceId: crawl.workspaceId, status: { in: ['queued', 'claimed'] } },
            data: { status: 'failed', reason: 'timeout' },
          });
        }
        await tx.$executeRaw`
          UPDATE "SiteCrawl" SET "status" = 'running', "phase" = ${phase}, "attempts" = ${attempts + 1}::int,
            "claimedAt" = ${NOW}, "startedAt" = COALESCE("startedAt", ${NOW}), "updatedAt" = ${NOW}
          WHERE "id" = ${crawl.id}`;
        return toJob(crawl);
      }, TX);
      if (job !== 'failed') return job;
    }
  }

  /** Ends a crawl without using its pages. */
  private async close(
    tx: Tx,
    crawl: CrawlRow,
    status: 'failed' | 'canceled',
    errorCode: SiteCrawlErrorCode | null = null,
  ): Promise<void> {
    if (crawl.quotaConsumed === null) await charge(tx, crawl);
    const workspaceId = crawl.workspaceId as WorkspaceId;
    await tx.siteCrawlPage.deleteMany({ where: { workspaceId, crawlId: crawl.id, status: 'staged' } });
    await tx.siteCrawl.update({ where: { id: crawl.id }, data: { status, errorCode, finishedAt: new Date() } });
    await saveEvent(tx, workspaceId, status === 'failed' ? 'setup.site_crawl.failed' : 'setup.site_crawl.canceled', {
      crawlId: crawl.id,
      sourceId: crawl.sourceId,
      ...(errorCode ? { reason: errorCode } : {}),
    });
  }

  private async crawlView(db: Tx | PrismaClient, row: CrawlRow): Promise<SiteCrawlView> {
    if (row.analysisStatus === 'pending') {
      const profile = await db.businessProfile.findUnique({ where: { workspaceId: row.workspaceId }, select: { id: true } });
      return profile ? mapSiteCrawlRow(row) : { ...mapSiteCrawlRow(row), analysis: 'waiting_for_profile' };
    }
    if (row.status !== 'running') return mapSiteCrawlRow(row);
    if (row.quotaConsumed !== null) return mapSiteCrawlRow(row);
    const groups = await db.siteCrawlUrl.groupBy({
      by: ['status'],
      where: { workspaceId: row.workspaceId, crawlId: row.id, kind: { not: 'gone_check' } },
      _count: true,
    });
    const count = (status: string) => groups.find((group) => group.status === status)?._count ?? 0;
    return mapSiteCrawlRow(row, { saved: count('done'), failed: count('failed') });
  }

  private async sourceView(
    db: Tx | PrismaClient,
    source: Prisma.SiteSourceGetPayload<object>,
  ): Promise<SiteSourceView> {
    const where = { workspaceId: source.workspaceId, sourceId: source.id };
    const [latest, published] = await Promise.all([
      db.siteCrawl.findFirst({ where, orderBy: { createdAt: 'desc' } }),
      db.siteCrawl.findFirst({
        where: { ...where, status: 'done' },
        orderBy: { finishedAt: 'desc' },
        select: { finishedAt: true },
      }),
    ]);
    return mapSiteSourceRow(source, latest && (await this.crawlView(db, latest)), published?.finishedAt ?? null);
  }
}

/**
 * Serializes everything that depends on quota, "one crawl per source" or "one active version".
 * NO KEY UPDATE, because a scanner that holds a crawl inserts rows that reference the workspace.
 */
async function lockWorkspace(tx: Tx, workspaceId: WorkspaceId): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Workspace" WHERE "id" = ${workspaceId} FOR NO KEY UPDATE`;
}

/** A source that no crawl ever took pages from, and none is trying to. */
const UNREAD = {
  pages: { none: {} },
  crawls: { none: { status: { in: ['pending', 'running', 'awaiting_approval', 'done'] } } },
} satisfies Prisma.SiteSourceWhereInput;

/** External pages that were tried and never read, or added long ago and never tried. */
async function removeUnread(tx: Tx, workspaceId: WorkspaceId): Promise<void> {
  const unread = await tx.siteSource.findMany({
    where: {
      workspaceId,
      kind: 'external_page',
      AND: [UNREAD, { OR: [{ crawls: { some: {} } }, { createdAt: { lt: new Date(Date.now() - 60 * 60_000) } }] }],
    },
    select: { id: true },
  });
  for (const { id } of unread) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one transaction, one connection
    await tx.siteSource.delete({ where: { id } });
    await saveEvent(tx, workspaceId, 'setup.site_source.deleted', { sourceId: id });
  }
}

/** After an owner's crawl all pages count as seen; after a scheduled one, only those it took. */
async function rememberUrls(tx: Tx, crawl: CrawlRow, discovered: string[]): Promise<void> {
  const { sourceId, workspaceId } = crawl;
  const row = await tx.siteKnownUrls.findUnique({ where: { sourceId } });
  const seen = row && crawl.requestedBy === null ? toStringList(crawl.urls) : [...toStringList(crawl.urls), ...discovered];
  const urls = [...new Set([...toStringList(row?.urls), ...seen])];
  await tx.siteKnownUrls.upsert({ where: { sourceId }, create: { sourceId, workspaceId, urls }, update: { urls } });
}

/** For an id that already passed a workspace check, or that the queue itself picked. */
async function lockCrawl(tx: Tx, crawlId: string): Promise<CrawlWithSource> {
  await tx.$queryRaw`SELECT "id" FROM "SiteCrawl" WHERE "id" = ${crawlId} FOR UPDATE`;
  const crawl = await tx.siteCrawl.findUnique({ where: { id: crawlId }, include: { source: true } });
  if (!crawl) throw new SiteCrawlNotFoundError();
  return crawl;
}

async function findLockedCrawl(tx: Tx, workspaceId: WorkspaceId, crawlId: string): Promise<CrawlWithSource | null> {
  await tx.$queryRaw`
    SELECT "id" FROM "SiteCrawl" WHERE "id" = ${crawlId} AND "workspaceId" = ${workspaceId} FOR UPDATE`;
  return tx.siteCrawl.findFirst({ where: { id: crawlId, workspaceId }, include: { source: true } });
}

function claimOf(job: UrlJob) {
  return { id: job.id, workspaceId: job.crawl.workspaceId, status: 'claimed', attempts: job.attempt };
}

function toJob(crawl: CrawlWithSource): CrawlJob {
  return {
    id: crawl.id,
    workspaceId: crawl.workspaceId as WorkspaceId,
    sourceId: crawl.sourceId,
    baseUrl: crawl.source.baseUrl,
    kind: crawl.source.kind as SiteSourceKind,
    mode: crawl.mode as SiteCrawlMode,
    urls: toStringList(crawl.urls),
    scanners: crawl.scanners,
  };
}

async function pagesUsed(db: Tx | PrismaClient, workspaceId: WorkspaceId, since: Date): Promise<number> {
  const [charged, reserved] = [
    await db.usageEvent.aggregate({
      where: { workspaceId, metric: 'site_pages', createdAt: { gte: since } },
      _sum: { quantity: true },
    }),
    await db.siteCrawl.aggregate({
      where: { workspaceId, status: { in: ['pending', 'running'] } },
      _sum: { quotaReserved: true },
    }),
  ];
  return (charged._sum.quantity ?? 0) + (reserved._sum.quotaReserved ?? 0);
}

/** Records what the crawl read, releases the rest of its reservation and drops its queue. Only once per crawl. */
async function charge(tx: Tx, crawl: CrawlRow): Promise<CrawlRow> {
  const workspaceId = crawl.workspaceId as WorkspaceId;
  const where = { workspaceId, crawlId: crawl.id };
  const saved = await tx.siteCrawlPage.count({ where: { ...where, status: 'staged' } });
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- one transaction, one connection
  const queue = await tx.siteCrawlUrl.findMany({ where, orderBy: { id: 'asc' } });
  const failures = queue
    .filter((row) => row.kind !== 'gone_check' && row.status === 'failed')
    .map((row) => ({ url: row.url, reason: row.reason ?? 'network' }));

  if (saved > 0) {
    await tx.usageEvent.create({
      data: {
        id: createId<'UsageEventId'>('uevt'),
        workspaceId,
        metric: 'site_pages',
        quantity: saved,
        metadata: JSON.stringify({ crawlId: crawl.id }),
      },
    });
  }
  await tx.siteCrawlUrl.deleteMany({ where });
  return tx.siteCrawl.update({
    where: { id: crawl.id },
    data: {
      quotaConsumed: saved,
      quotaReserved: 0,
      processedCount: saved + failures.length,
      savedCount: saved,
      failedCount: failures.length,
      failures,
      goneUrls: queue.filter((row) => row.status === 'gone').map((row) => row.url),
    },
  });
}

async function closeAnalysis(tx: Tx, job: AnalysisJob, status: SiteAnalysisStatus): Promise<void> {
  const { crawlId, workspaceId, sourceId, attempt } = job;
  const { count } = await tx.siteCrawl.updateMany({
    where: { id: crawlId, workspaceId, analysisStatus: 'running', analysisAttempts: attempt },
    data: { analysisStatus: status },
  });
  if (count) await saveEvent(tx, workspaceId, 'setup.site_analysis.completed', { crawlId, sourceId, status });
}

function toNodes(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((node) => typeof node === 'object' && node !== null) : [];
}

/** Ids and counts only: never an address or a text. */
async function saveEvent(
  tx: Tx,
  workspaceId: WorkspaceId,
  type: EventType,
  payload: Record<string, unknown>,
): Promise<void> {
  await new PrismaEventStore(tx).save(createEvent({ type, workspaceId, payload }));
}
