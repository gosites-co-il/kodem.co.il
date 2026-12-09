-- Guest name searches reserve their per-IP slot before the workspace exists.
-- Additive only: relaxes NOT NULL, no rows touched.

-- AlterTable
ALTER TABLE "BusinessSearchLog" ALTER COLUMN "workspaceId" DROP NOT NULL;
