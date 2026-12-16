-- Stage 3, slice 5: contact groups and custom field values.
-- Additive only: two columns with empty defaults. Existing contacts get an
-- empty group list and no custom field values; no row is rewritten.

-- AlterTable
ALTER TABLE "CrmContact" ADD COLUMN "customFields" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN "groupIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
