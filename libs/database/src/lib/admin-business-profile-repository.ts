import {
  normalizePlanId,
  type AdminBusinessDetails,
  type AdminBusinessProfile,
  type AdminBusinessStats,
  type AdminOwnedWorkspace,
  type AuditAction,
  type ChannelStatus,
  type ChannelType,
  type ConnectionStatus,
  type UserId,
  type WorkspaceId,
  type WorkspaceStatus,
} from '@kodem/contracts';
import { getPrismaClient } from './client';
import { mapProfileRowToDomain } from './mappers';

const ACTIVITY_LIMIT = 15;

/** Read-only queries behind the admin business profile. */
export class AdminBusinessProfileRepository {
  private readonly db = getPrismaClient();

  async business(workspaceId: WorkspaceId): Promise<AdminBusinessDetails | null> {
    const [row, report] = await Promise.all([
      this.db.businessProfile.findUnique({ where: { workspaceId } }),
      this.db.businessReport.findUnique({ where: { workspaceId }, select: { approvedAt: true } }),
    ]);
    if (!row) return null;
    const profile = mapProfileRowToDomain(row);
    return {
      legalName: profile.legalName ?? null,
      description: profile.description ?? null,
      industry: profile.industry ?? null,
      website: profile.website ?? null,
      emails: profile.emails,
      phones: profile.phones,
      addresses: profile.addresses,
      socialProfiles: profile.socialProfiles,
      services: profile.services,
      approvedAt: report?.approvedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async customer(userId: UserId): Promise<AdminBusinessProfile['customer'] | null> {
    const [user, session] = await Promise.all([
      this.db.user.findUnique({ where: { id: userId } }),
      this.db.authToken.findFirst({
        where: { userId, type: 'refresh' },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
    ]);
    if (!user) return null;
    return {
      id: user.id as UserId,
      name: user.name,
      email: user.email,
      emailVerified: Boolean(user.emailVerifiedAt),
      createdAt: user.createdAt.toISOString(),
      lastSeenAt: session?.createdAt.toISOString() ?? null,
    };
  }

  async ownedWorkspaces(ownerId: UserId): Promise<AdminOwnedWorkspace[]> {
    const rows = await this.db.workspace.findMany({
      where: { ownerId },
      orderBy: { createdAt: 'desc' },
      include: {
        subscription: { select: { planId: true } },
        _count: { select: { members: true, conversations: true, crmLeads: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id as WorkspaceId,
      name: row.name,
      slug: row.slug,
      status: row.status as WorkspaceStatus,
      planId: normalizePlanId(row.subscription?.planId),
      memberCount: row._count.members,
      conversationCount: row._count.conversations,
      leadCount: row._count.crmLeads,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async stats(
    workspaceId: WorkspaceId,
    since: Date,
  ): Promise<Omit<AdminBusinessStats, 'dailyInbound'>> {
    const recent = { workspaceId, createdAt: { gte: since } };
    const outbound = { workspaceId, direction: 'outbound', time: { gte: since } };
    const [
      contacts,
      leads,
      leadsRecent,
      conversations,
      conversationsRecent,
      openHandoffs,
      outboundRecent,
      agentRepliesRecent,
      last,
      failedEventsRecent,
      failedNotificationsRecent,
    ] = await Promise.all([
      this.db.crmContact.count({ where: { workspaceId } }),
      this.db.crmLead.count({ where: { workspaceId } }),
      this.db.crmLead.count({ where: recent }),
      this.db.conversation.count({ where: { workspaceId } }),
      this.db.conversation.count({ where: recent }),
      this.db.conversation.count({ where: { workspaceId, agentStatus: 'handoff', status: 'open' } }),
      this.db.conversationMessage.count({ where: outbound }),
      this.db.conversationMessage.count({
        where: { ...outbound, metadata: { contains: '"author":"agent"' } },
      }),
      this.db.conversation.aggregate({ where: { workspaceId }, _max: { lastMessageAt: true } }),
      this.db.event.count({ where: { workspaceId, status: 'failed', occurredAt: { gte: since } } }),
      this.db.notificationOutbox.count({ where: { ...recent, status: 'failed' } }),
    ]);
    return {
      contacts,
      leads,
      leadsRecent,
      conversations,
      conversationsRecent,
      openHandoffs,
      outboundRecent,
      agentRepliesRecent,
      lastMessageAt: last._max.lastMessageAt?.toISOString() ?? null,
      failedEventsRecent,
      failedNotificationsRecent,
    };
  }

  /** Customer messages by Israel calendar day; days without any are absent. */
  async inboundByDay(workspaceId: WorkspaceId, since: Date): Promise<Map<string, number>> {
    const rows = await this.db.$queryRaw<{ day: string; count: number }[]>`
      SELECT to_char("time" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Jerusalem', 'YYYY-MM-DD') AS day,
             count(*)::int AS count
      FROM "ConversationMessage"
      WHERE "workspaceId" = ${workspaceId} AND "direction" = 'inbound' AND "time" >= ${since}
      GROUP BY 1`;
    return new Map(rows.map((row) => [row.day, row.count]));
  }

  async setup(
    workspaceId: WorkspaceId,
  ): Promise<Pick<AdminBusinessProfile, 'connections' | 'channels' | 'agent' | 'activity'>> {
    const [connections, channels, agent, activity] = await Promise.all([
      this.db.workspaceConnection.findMany({
        where: { workspaceId },
        orderBy: { createdAt: 'desc' },
        select: { id: true, integrationId: true, status: true, externalAccountName: true, createdAt: true },
      }),
      this.db.workspaceChannel.findMany({
        where: { workspaceId, status: { not: 'not_configured' } },
        orderBy: { type: 'asc' },
        select: { type: true, status: true },
      }),
      this.db.agentSettings.findUnique({
        where: { workspaceId },
        select: { enabled: true, triedAt: true },
      }),
      this.db.auditEvent.findMany({
        where: { workspaceId },
        orderBy: { createdAt: 'desc' },
        take: ACTIVITY_LIMIT,
        select: { id: true, action: true, createdAt: true, actor: { select: { name: true } } },
      }),
    ]);
    return {
      connections: connections.map((row) => ({
        id: row.id,
        integrationId: row.integrationId,
        status: row.status as ConnectionStatus,
        accountName: row.externalAccountName,
        connectedAt: row.createdAt.toISOString(),
      })),
      channels: channels.map((row) => ({
        type: row.type as ChannelType,
        status: row.status as ChannelStatus,
      })),
      agent: { enabled: agent?.enabled ?? false, triedAt: agent?.triedAt?.toISOString() ?? null },
      activity: activity.map((row) => ({
        id: row.id,
        action: row.action as AuditAction,
        actorName: row.actor?.name ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }
}
