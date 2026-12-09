import {
  defaultAgentSettings,
  parseChannelModes,
  type AgentSettings,
  type ConversationAgentStatus,
  type WorkspaceId,
} from '@kodem/contracts';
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
}
