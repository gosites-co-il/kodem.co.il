-- CreateTable
CREATE TABLE "SiteSource" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "excludedUrls" JSONB NOT NULL DEFAULT '[]',
    "every" TEXT NOT NULL DEFAULT 'off',
    "nextCrawlAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteCrawl" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "requestedBy" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "mode" TEXT NOT NULL,
    "phase" TEXT NOT NULL DEFAULT 'preparing',
    "idempotencyKey" TEXT NOT NULL,
    "urls" JSONB NOT NULL,
    "scanners" INTEGER NOT NULL DEFAULT 1,
    "blockedStreak" INTEGER NOT NULL DEFAULT 0,
    "lastServedAt" TIMESTAMP(3),
    "failures" JSONB NOT NULL DEFAULT '[]',
    "goneUrls" JSONB NOT NULL DEFAULT '[]',
    "discoveryComplete" BOOLEAN NOT NULL DEFAULT false,
    "discoveredCount" INTEGER NOT NULL DEFAULT 0,
    "processedCount" INTEGER NOT NULL DEFAULT 0,
    "savedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "quotaReserved" INTEGER NOT NULL DEFAULT 0,
    "quotaConsumed" INTEGER,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "claimedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "analysisStatus" TEXT,
    "analysisClaimedAt" TIMESTAMP(3),
    "analysisAttempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteCrawl_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteCrawlPage" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "crawlId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "canonicalUrl" TEXT,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'staged',
    "change" TEXT,
    "title" TEXT,
    "text" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "contentLength" INTEGER NOT NULL,
    "httpStatus" INTEGER NOT NULL,
    "extractionVersion" INTEGER NOT NULL,
    "language" TEXT,
    "structuredData" JSONB NOT NULL DEFAULT '[]',
    "fetchedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteCrawlPage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteCrawlUrl" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "crawlId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'page',
    "status" TEXT NOT NULL DEFAULT 'queued',
    "reason" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "claimedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteCrawlUrl_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteHostSlot" (
    "host" TEXT NOT NULL,
    "nextAt" TIMESTAMP(3) NOT NULL,
    "intervalMs" INTEGER NOT NULL DEFAULT 1000,
    "goodStreak" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteHostSlot_pkey" PRIMARY KEY ("host")
);

-- CreateIndex
CREATE INDEX "SiteSource_nextCrawlAt_idx" ON "SiteSource"("nextCrawlAt");

-- CreateIndex
CREATE UNIQUE INDEX "SiteSource_workspaceId_kind_baseUrl_key" ON "SiteSource"("workspaceId", "kind", "baseUrl");

-- CreateIndex
CREATE INDEX "SiteCrawl_status_createdAt_idx" ON "SiteCrawl"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SiteCrawl_sourceId_createdAt_idx" ON "SiteCrawl"("sourceId", "createdAt");

-- CreateIndex
CREATE INDEX "SiteCrawl_analysisStatus_idx" ON "SiteCrawl"("analysisStatus");

-- CreateIndex
CREATE UNIQUE INDEX "SiteCrawl_workspaceId_idempotencyKey_key" ON "SiteCrawl"("workspaceId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "SiteCrawlPage_workspaceId_sourceId_url_status_idx" ON "SiteCrawlPage"("workspaceId", "sourceId", "url", "status");

-- CreateIndex
CREATE INDEX "SiteCrawlPage_workspaceId_crawlId_idx" ON "SiteCrawlPage"("workspaceId", "crawlId");

-- CreateIndex
CREATE UNIQUE INDEX "SiteCrawlPage_sourceId_url_version_key" ON "SiteCrawlPage"("sourceId", "url", "version");

-- CreateIndex
CREATE INDEX "SiteCrawlUrl_crawlId_status_idx" ON "SiteCrawlUrl"("crawlId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SiteCrawlUrl_crawlId_url_key" ON "SiteCrawlUrl"("crawlId", "url");

-- AddForeignKey
ALTER TABLE "SiteSource" ADD CONSTRAINT "SiteSource_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteCrawl" ADD CONSTRAINT "SiteCrawl_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteCrawl" ADD CONSTRAINT "SiteCrawl_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "SiteSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteCrawlPage" ADD CONSTRAINT "SiteCrawlPage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteCrawlPage" ADD CONSTRAINT "SiteCrawlPage_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "SiteSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteCrawlPage" ADD CONSTRAINT "SiteCrawlPage_crawlId_fkey" FOREIGN KEY ("crawlId") REFERENCES "SiteCrawl"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteCrawlUrl" ADD CONSTRAINT "SiteCrawlUrl_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteCrawlUrl" ADD CONSTRAINT "SiteCrawlUrl_crawlId_fkey" FOREIGN KEY ("crawlId") REFERENCES "SiteCrawl"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Prisma cannot express partial indexes. Local databases use db:push and do not
-- get them, so the repository enforces both rules under a lock as well.
CREATE UNIQUE INDEX "SiteCrawl_one_running" ON "SiteCrawl"("sourceId") WHERE "status" IN ('pending', 'running');
CREATE UNIQUE INDEX "SiteCrawlPage_one_active" ON "SiteCrawlPage"("sourceId", "url") WHERE "status" = 'active';
