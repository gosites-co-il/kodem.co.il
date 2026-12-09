-- One-off cleanup: duplicated insights and recommendations.
--
-- Before the worker started replacing a workspace's engine output, every processed
-- event appended another copy, so workspaces accumulated duplicate insights and
-- several "primary" recommendations. Rows from one pipeline run are written by a
-- single INSERT and share the same createdAt, so the newest batch per workspace is
-- the current one and everything older is a duplicate.
--
-- Run step 1 first and review the counts. Run step 2 only after review.

-- Step 1: preview (read-only)
SELECT 'InsightRecord' AS table_name, r."workspaceId",
       COUNT(*) AS total_rows,
       COUNT(*) FILTER (WHERE r."createdAt" < latest.max_created) AS rows_to_delete
FROM "InsightRecord" r
JOIN (SELECT "workspaceId", MAX("createdAt") AS max_created
      FROM "InsightRecord" GROUP BY "workspaceId") latest
  ON latest."workspaceId" = r."workspaceId"
GROUP BY r."workspaceId"
HAVING COUNT(*) FILTER (WHERE r."createdAt" < latest.max_created) > 0
UNION ALL
SELECT 'RecommendationRecord', r."workspaceId",
       COUNT(*),
       COUNT(*) FILTER (WHERE r."createdAt" < latest.max_created)
FROM "RecommendationRecord" r
JOIN (SELECT "workspaceId", MAX("createdAt") AS max_created
      FROM "RecommendationRecord" GROUP BY "workspaceId") latest
  ON latest."workspaceId" = r."workspaceId"
GROUP BY r."workspaceId"
HAVING COUNT(*) FILTER (WHERE r."createdAt" < latest.max_created) > 0
ORDER BY 1, 2;

-- Step 2: delete everything but the newest batch per workspace
-- BEGIN;
--
-- DELETE FROM "InsightRecord" r
-- USING (SELECT "workspaceId", MAX("createdAt") AS max_created
--        FROM "InsightRecord" GROUP BY "workspaceId") latest
-- WHERE latest."workspaceId" = r."workspaceId"
--   AND r."createdAt" < latest.max_created;
--
-- DELETE FROM "RecommendationRecord" r
-- USING (SELECT "workspaceId", MAX("createdAt") AS max_created
--        FROM "RecommendationRecord" GROUP BY "workspaceId") latest
-- WHERE latest."workspaceId" = r."workspaceId"
--   AND r."createdAt" < latest.max_created;
--
-- -- Verify: re-run step 1 (expect no rows), then:
-- COMMIT;
