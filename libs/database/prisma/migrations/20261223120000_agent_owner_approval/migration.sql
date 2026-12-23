-- The agent answers customers only after the owner tried it and turned it on.

-- AlterTable
ALTER TABLE "AgentSettings" ADD COLUMN "triedAt" TIMESTAMP(3);

-- Agents that were switched on by connecting a channel, and whose settings the
-- owner never touched, wait for the owner's approval.
UPDATE "AgentSettings"
SET "enabled" = false
WHERE "enabled" = true
  AND "channelModes" = '{}'
  AND "handoffMessage" = ''
  AND "updatedAt" - "createdAt" < INTERVAL '1 second';

-- Owners who already manage their agent keep it as it is.
UPDATE "AgentSettings" SET "triedAt" = "updatedAt" WHERE "enabled" = true;

-- WhatsApp numbers connected before connecting also opened the channel.
INSERT INTO "WorkspaceChannel" ("id", "workspaceId", "type", "status", "createdAt", "updatedAt")
SELECT 'chan_' || md5("workspaceId" || ':whatsapp'), "workspaceId", 'whatsapp', 'connected', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT "workspaceId"
  FROM "WorkspaceConnection"
  WHERE "integrationId" = 'whatsapp' AND "status" = 'connected' AND "metadata" LIKE '%"phoneNumberId":"%'
) AS connected
ON CONFLICT ("workspaceId", "type") DO NOTHING;

INSERT INTO "ChannelConnectionBinding" ("id", "channelId", "connectionId", "isPrimary")
SELECT DISTINCT ON (channel."id") 'cbind_' || md5(channel."id"), channel."id", connection."id", true
FROM "WorkspaceChannel" AS channel
JOIN "WorkspaceConnection" AS connection
  ON connection."workspaceId" = channel."workspaceId"
  AND connection."integrationId" = 'whatsapp'
  AND connection."status" = 'connected'
  AND connection."metadata" LIKE '%"phoneNumberId":"%'
WHERE channel."id" = 'chan_' || md5(channel."workspaceId" || ':whatsapp')
ORDER BY channel."id", connection."updatedAt" DESC;
