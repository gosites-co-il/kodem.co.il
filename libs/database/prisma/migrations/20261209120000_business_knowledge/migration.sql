-- Business knowledge for the AI agent (hours, prices, FAQ, policies).
-- Additive only: existing rows get an empty object; no data is changed.
ALTER TABLE "BusinessProfile" ADD COLUMN "knowledge" TEXT NOT NULL DEFAULT '{}';
