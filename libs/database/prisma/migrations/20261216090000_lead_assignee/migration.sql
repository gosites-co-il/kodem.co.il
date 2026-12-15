-- Stage 3, slice 2: the team member responsible for a lead.
-- Additive only: a nullable column, an index and a foreign key. Existing
-- leads keep assigneeId NULL (unassigned). Deleting a user unassigns.

-- AlterTable
ALTER TABLE "CrmLead" ADD COLUMN "assigneeId" TEXT;

-- CreateIndex
CREATE INDEX "CrmLead_workspaceId_assigneeId_idx" ON "CrmLead"("workspaceId", "assigneeId");

-- AddForeignKey
ALTER TABLE "CrmLead" ADD CONSTRAINT "CrmLead_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
