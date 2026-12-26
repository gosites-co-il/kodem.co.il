-- Without a business profile the analysis failed before it read any page. Now it waits for the profile.
UPDATE "SiteCrawl" c
SET "analysisStatus" = 'pending', "analysisAttempts" = 0, "analysisClaimedAt" = NULL
WHERE c."analysisStatus" = 'failed'
  AND NOT EXISTS (SELECT 1 FROM "BusinessProfile" p WHERE p."workspaceId" = c."workspaceId");
