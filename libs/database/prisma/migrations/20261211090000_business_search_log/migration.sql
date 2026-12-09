-- Business name search (marketing hero): rate-limit and cache log.
-- Additive only: one new table, no existing rows touched.

-- CreateTable
CREATE TABLE "BusinessSearchLog" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "ipHash" TEXT NOT NULL,
    "queryKey" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "result" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessSearchLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BusinessSearchLog_ipHash_createdAt_idx" ON "BusinessSearchLog"("ipHash", "createdAt");

-- CreateIndex
CREATE INDEX "BusinessSearchLog_queryKey_createdAt_idx" ON "BusinessSearchLog"("queryKey", "createdAt");

-- CreateIndex
CREATE INDEX "BusinessSearchLog_workspaceId_idx" ON "BusinessSearchLog"("workspaceId");

-- AddForeignKey
ALTER TABLE "BusinessSearchLog" ADD CONSTRAINT "BusinessSearchLog_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
