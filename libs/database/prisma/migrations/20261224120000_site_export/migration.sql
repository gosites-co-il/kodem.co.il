-- CreateTable
CREATE TABLE "SiteExport" (
    "sourceId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextTryAt" TIMESTAMP(3) NOT NULL,
    "leasedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteExport_pkey" PRIMARY KEY ("sourceId")
);

-- CreateIndex
CREATE INDEX "SiteExport_nextTryAt_idx" ON "SiteExport"("nextTryAt");
