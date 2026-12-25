import type { ExportPage, WorkspaceId } from '@kodem/contracts';
import { Prisma, PrismaClient, getPrismaClient } from './client';

export interface ExportJob {
  workspaceId: WorkspaceId;
  sourceId: string;
  /** Grows with each request, so that one made during an export is not lost. */
  revision: number;
  attempt: number;
}

const LEASE_MINUTES = 15;
const MAX_WAIT_MINUTES = 6 * 60;
/** The database clock, in the time zone Prisma stores. */
const NOW = Prisma.sql`(clock_timestamp() AT TIME ZONE 'UTC')`;

/** Call it in the transaction that changes the active pages of these sources. */
export async function requestExport(
  tx: Prisma.TransactionClient,
  workspaceId: WorkspaceId,
  sourceIds: string[],
): Promise<void> {
  for (const sourceId of [...sourceIds].sort()) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- locks rows in sorted order, so two transactions cannot deadlock
    await tx.$executeRaw`
      INSERT INTO "SiteExport" ("sourceId", "workspaceId", "nextTryAt", "updatedAt")
      VALUES (${sourceId}, ${workspaceId}, ${NOW}, ${NOW})
      ON CONFLICT ("sourceId") DO UPDATE SET
        "revision" = "SiteExport"."revision" + 1, "attempts" = 0, "nextTryAt" = ${NOW}, "updatedAt" = ${NOW}`;
  }
}

/** The sources whose files have to be made equal to the database. */
export class SiteExportRepository {
  constructor(private readonly db: PrismaClient = getPrismaClient()) {}

  async claimExport(): Promise<ExportJob | null> {
    const [row] = await this.db.$queryRaw<{ workspaceId: string; sourceId: string; revision: number; attempts: number }[]>`
      UPDATE "SiteExport" SET "attempts" = "attempts" + 1, "updatedAt" = ${NOW},
        "leasedUntil" = ${NOW} + make_interval(mins => ${LEASE_MINUTES}::int)
      WHERE "sourceId" = (
        SELECT "sourceId" FROM "SiteExport"
        WHERE "nextTryAt" <= ${NOW} AND ("leasedUntil" IS NULL OR "leasedUntil" < ${NOW})
        ORDER BY "nextTryAt" LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING "workspaceId", "sourceId", "revision", "attempts"`;
    if (!row) return null;
    return {
      workspaceId: row.workspaceId as WorkspaceId,
      sourceId: row.sourceId,
      revision: row.revision,
      attempt: row.attempts,
    };
  }

  async exportPages({ workspaceId, sourceId }: ExportJob, after: string | null, take: number): Promise<ExportPage[]> {
    const rows = await this.db.siteCrawlPage.findMany({
      where: { workspaceId, sourceId, status: 'active', ...(after ? { id: { gt: after } } : {}) },
      select: { id: true, url: true, title: true, text: true, language: true, fetchedAt: true },
      orderBy: { id: 'asc' },
      take,
    });
    return rows.map((row) => ({ ...row, fetchedAt: row.fetchedAt.toISOString() }));
  }

  async completeExport({ sourceId, workspaceId, revision }: ExportJob): Promise<void> {
    const { count } = await this.db.siteExport.deleteMany({ where: { sourceId, workspaceId, revision } });
    if (count === 0) await this.db.siteExport.updateMany({ where: { sourceId, workspaceId }, data: { leasedUntil: null } });
  }

  /** Never gives up: the files of a deleted customer have to go. */
  async retryExport({ sourceId, workspaceId, revision, attempt }: ExportJob): Promise<void> {
    const minutes = Math.min(MAX_WAIT_MINUTES, 2 ** Math.min(attempt, 10));
    await this.db.$executeRaw`
      UPDATE "SiteExport" SET "leasedUntil" = NULL, "updatedAt" = ${NOW},
        "nextTryAt" = CASE WHEN "revision" = ${revision}::int
          THEN ${NOW} + make_interval(mins => ${minutes}::int) ELSE "nextTryAt" END
      WHERE "sourceId" = ${sourceId} AND "workspaceId" = ${workspaceId}`;
  }
}
