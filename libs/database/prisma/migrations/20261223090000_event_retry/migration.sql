-- Retries for events whose processing failed (first use: agent replies).
-- Additive only: existing events keep zero failed attempts and no wait.

-- AlterTable
ALTER TABLE "Event" ADD COLUMN "failedAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "nextAttemptAt" TIMESTAMP(3);
