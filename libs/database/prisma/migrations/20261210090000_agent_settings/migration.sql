-- Stage 2: AI agent in channels. Additive only: one new table, two new
-- columns with defaults. No existing rows are changed; workspaces without an
-- AgentSettings row keep the agent off.

-- CreateTable
CREATE TABLE "AgentSettings" (
    "workspaceId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "channelModes" TEXT NOT NULL DEFAULT '{}',
    "handoffMessage" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentSettings_pkey" PRIMARY KEY ("workspaceId")
);

-- AddForeignKey
ALTER TABLE "AgentSettings" ADD CONSTRAINT "AgentSettings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN "agentStatus" TEXT NOT NULL DEFAULT 'active';
ALTER TABLE "Conversation" ADD COLUMN "handoffAt" TIMESTAMP(3);
