import {
  defaultAgentSettings,
  parseChannelModes,
  type AgentSettings,
  type ConversationAgentStatus,
  type WorkspaceId,
} from '@kodem/contracts';
import { createId } from '@kodem/contracts';
import { getPrismaClient } from './client';

export class AgentSettingsRepository {
  private readonly db = getPrismaClient();

  /** Stored settings, or the "agent off" defaults when there is no row. */
  async find(workspaceId: WorkspaceId): Promise<AgentSettings> {
    const row = await this.db.agentSettings.findUnique({ where: { workspaceId } });
    if (!row) return defaultAgentSettings();
    return {
      enabled: row.enabled,
      channelModes: parseChannelModes(row.channelModes),
      handoffMessage: row.handoffMessage,
    };
  }

  async save(workspaceId: WorkspaceId, settings: AgentSettings): Promise<AgentSettings> {
    const data = {
      enabled: settings.enabled,
      channelModes: JSON.stringify(parseChannelModes(settings.channelModes)),
      handoffMessage: settings.handoffMessage.trim().slice(0, 500),
    };
    await this.db.agentSettings.upsert({
      where: { workspaceId },
      create: { workspaceId, ...data },
      update: data,
    });
    return this.find(workspaceId);
  }

  /**
   * Turn the agent on for a workspace that never had settings (a channel was
   * just connected). Existing settings, including "off", are left alone.
   */
  async enableIfNew(workspaceId: WorkspaceId): Promise<void> {
    await this.db.agentSettings.upsert({
      where: { workspaceId },
      create: { workspaceId, enabled: true },
      update: {},
    });
  }
}

export class ConversationAgentRepository {
  private readonly db = getPrismaClient();

  /** Set the agent state of one conversation, scoped to its workspace. */
  async setStatus(
    workspaceId: WorkspaceId,
    conversationId: string,
    status: ConversationAgentStatus,
  ): Promise<boolean> {
    const result = await this.db.conversation.updateMany({
      where: { id: conversationId, workspaceId },
      data: { agentStatus: status, handoffAt: status === 'handoff' ? new Date() : null },
    });
    return result.count > 0;
  }

  /** The conversation and its latest messages (oldest first), scoped to the workspace. */
  async loadThread(
    workspaceId: WorkspaceId,
    conversationId: string,
    limit = 13,
  ): Promise<AgentThread | null> {
    const conversation = await this.db.conversation.findFirst({
      where: { id: conversationId, workspaceId },
      select: {
        id: true,
        channel: true,
        agentStatus: true,
        externalThreadKey: true,
        contactId: true,
        leadId: true,
      },
    });
    if (!conversation) return null;
    const rows = await this.db.conversationMessage.findMany({
      where: { workspaceId, conversationId },
      orderBy: { time: 'desc' },
      take: limit,
      select: { id: true, direction: true, body: true, messageType: true, time: true, metadata: true },
    });
    return {
      conversation: {
        ...conversation,
        agentStatus: toAgentStatus(conversation.agentStatus),
      },
      messages: rows.reverse().map((row) => ({ ...row, metadata: readMetadata(row.metadata) })),
    };
  }

  /** Whether the agent already answered this inbound message. */
  async hasReplyTo(workspaceId: WorkspaceId, messageId: string): Promise<boolean> {
    const count = await this.db.conversationMessage.count({
      where: { workspaceId, direction: 'outbound', metadata: { contains: `"replyTo":"${messageId}"` } },
    });
    return count > 0;
  }

  async countAgentRepliesSince(
    workspaceId: WorkspaceId,
    conversationId: string,
    since: Date,
  ): Promise<number> {
    return this.db.conversationMessage.count({
      where: {
        workspaceId,
        conversationId,
        direction: 'outbound',
        time: { gte: since },
        metadata: { contains: '"author":"agent"' },
      },
    });
  }

  /** Record a message the agent sent and update the conversation preview. */
  async appendAgentReply(
    workspaceId: WorkspaceId,
    conversationId: string,
    input: { body: string; externalMessageId?: string; metadata: Record<string, unknown> },
  ): Promise<string> {
    const id = createId('msg');
    const now = new Date();
    await this.db.$transaction([
      this.db.conversationMessage.create({
        data: {
          id,
          workspaceId,
          conversationId,
          direction: 'outbound',
          body: input.body,
          externalMessageId: input.externalMessageId || `agent_${id}`,
          messageType: 'text',
          metadata: JSON.stringify({ ...input.metadata, author: 'agent' }),
          time: now,
        },
      }),
      this.db.conversation.updateMany({
        where: { id: conversationId, workspaceId },
        data: { preview: input.body.slice(0, 180), lastMessageDirection: 'outbound', lastMessageAt: now },
      }),
    ]);
    return id;
  }
}

export interface AgentThreadMessage {
  id: string;
  direction: string;
  body: string;
  messageType: string;
  time: Date;
  metadata: Record<string, unknown>;
}

export interface AgentThread {
  conversation: {
    id: string;
    channel: string;
    agentStatus: ConversationAgentStatus;
    externalThreadKey: string;
    contactId: string;
    leadId: string | null;
  };
  messages: AgentThreadMessage[];
}

function toAgentStatus(value: string): ConversationAgentStatus {
  return value === 'handoff' || value === 'off' ? value : 'active';
}

function readMetadata(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
