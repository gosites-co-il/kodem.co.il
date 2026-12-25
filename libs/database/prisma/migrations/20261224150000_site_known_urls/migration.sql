-- AlterTable
ALTER TABLE "SiteCrawl" ADD COLUMN "resumeAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "SiteKnownUrls" (
    "sourceId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "urls" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteKnownUrls_pkey" PRIMARY KEY ("sourceId")
);

-- AddForeignKey
ALTER TABLE "SiteKnownUrls" ADD CONSTRAINT "SiteKnownUrls_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "SiteSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;
