-- Recovery of events whose worker stopped in the middle of processing them.
-- Additive only.

-- AlterTable
ALTER TABLE "Event" ADD COLUMN "claimedAt" TIMESTAMP(3),
ADD COLUMN "interruptions" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "sendStartedAt" TIMESTAMP(3);
