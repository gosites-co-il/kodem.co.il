-- The agent answers customers only from facts the owner approved.

-- AlterTable
ALTER TABLE "AgentSettings" ADD COLUMN "approvedOnly" BOOLEAN NOT NULL DEFAULT true;

-- Agents already answering customers keep answering until their owner has
-- approved the facts, so they do not go silent.
UPDATE "AgentSettings" SET "approvedOnly" = false WHERE "enabled" = true;
