import {
  defaultAgentSettings,
  parseChannelModes,
  toConversationAgentStatus,
  type AgentSettings,
  type AgentActivity,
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
      tried: row.triedAt !== null,
      approvedOnly: row.approvedOnly,
      channelModes: parseChannelModes(row.channelModes),
      handoffMessage: row.handoffMessage,
    };
  }

  async save(workspaceId: WorkspaceId, settings: AgentSettings): Promise<AgentSettings> {
    const data = {
      enabled: settings.enabled,
      channelModes: JSON.stringify(parseChannelModes(settings.channelModes)),
      handoffMessage: settings.handoffMessage.trim().slice(0, 500),
      // Turned off and on again, the agent follows the same rule as everyone.
      ...(settings.enabled ? {} : { approvedOnly: true }),
    };
    await this.db.agentSettings.upsert({
      where: { workspaceId },
      create: { workspaceId, ...data },
      update: data,
    });
    return this.find(workspaceId);
  }

  /** From now on the agent answers only from approved facts. */
  async requireApprovedFacts(workspaceId: WorkspaceId): Promise<void> {
    await this.db.agentSettings.updateMany({
      where: { workspaceId, approvedOnly: false },
      data: { approvedOnly: true },
    });
  }

  /** The owner got a reply in "try your agent". Keeps the first time; never turns the agent on. */
  async markTried(workspaceId: WorkspaceId): Promise<void> {
    await this.db.agentSettings.upsert({
      where: { workspaceId },
      create: { workspaceId },
      update: {},
    });
    await this.db.agentSettings.updateMany({
      where: { workspaceId, triedAt: null },
      data: { triedAt: new Date() },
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
        handoffAt: true,
        externalThreadKey: true,
        contactId: true,
        leadId: true,
        contact: { select: { name: true, phone: true, email: true } },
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
        agentStatus: toConversationAgentStatus(conversation.agentStatus),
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

/** Lead details the agent collected, ready to store. */
export interface AgentLeadCapture {
  name?: string;
  phone?: string;
  email?: string;
  need?: string;
  channel: string;
}

export interface AgentLeadResult {
  leadId: string;
  created: boolean;
  name: string;
  status: string;
  source: string | null;
  ownerEmail?: string;
}

/** The generic contact name used before a customer gives theirs. */
const PLACEHOLDER_NAME = 'איש קשר';

/** A name Kodem filled in itself, or a channel username: the real one may replace it. */
export function isPlaceholderName(name: string): boolean {
  return name === PLACEHOLDER_NAME || name.startsWith('@');
}

/** The name to store instead of the current one: a real one, or a full one instead of a single word. */
export function betterName(current: string, given: string | undefined): string | undefined {
  const name = given?.trim();
  if (!name) return undefined;
  const isFuller = !/\s/.test(current.trim()) && /\s/.test(name);
  return isPlaceholderName(current) || isFuller ? name : undefined;
}

export class AgentLeadRepository {
  private readonly db = getPrismaClient();

  /** Where to send owner notifications for a workspace. */
  async ownerEmail(workspaceId: WorkspaceId): Promise<string | undefined> {
    const workspace = await this.db.workspace.findUnique({
      where: { id: workspaceId },
      select: { owner: { select: { email: true } } },
    });
    return workspace?.owner.email?.trim() || undefined;
  }

  /**
   * Create the conversation's lead from what the agent collected, or fill in
   * the existing one. Never overwrites a full name, phone or email the business
   * already has; the need is added to the notes once.
   */
  async capture(
    workspaceId: WorkspaceId,
    conversationId: string,
    details: AgentLeadCapture,
  ): Promise<AgentLeadResult | null> {
    return this.db.$transaction(async (tx) => {
      const conversation = await tx.conversation.findFirst({
        where: { id: conversationId, workspaceId },
        select: { leadId: true, contact: { select: { id: true, name: true, phone: true, email: true } } },
      });
      if (!conversation) return null;
      const contact = conversation.contact;
      const name = details.name?.trim();
      const phone = details.phone?.trim();
      const email = details.email?.trim();
      const need = details.need?.trim();

      const contactData: { name?: string; phone?: string; email?: string } = {};
      const contactName = betterName(contact.name, name);
      if (contactName) contactData.name = contactName;
      if (phone && !contact.phone) contactData.phone = phone;
      if (email && !contact.email) contactData.email = email;
      if (Object.keys(contactData).length) {
        await tx.crmContact.update({ where: { id: contact.id }, data: contactData });
      }

      const needNote = need ? `צורך (מהסוכן): ${need}` : undefined;
      const existing = conversation.leadId
        ? await tx.crmLead.findFirst({ where: { id: conversation.leadId, workspaceId } })
        : null;

      if (existing) {
        const data: { name?: string; phone?: string; email?: string; notes?: string } = {};
        const leadName = betterName(existing.name, name);
        if (leadName) data.name = leadName;
        if (phone && !existing.phone) data.phone = phone;
        if (email && !existing.email) data.email = email;
        if (needNote && !existing.notes?.includes(needNote)) {
          data.notes = existing.notes ? `${existing.notes}
${needNote}` : needNote;
        }
        const lead = Object.keys(data).length
          ? await tx.crmLead.update({ where: { id: existing.id }, data })
          : existing;
        return { leadId: lead.id, created: false, name: lead.name, status: lead.status, source: lead.source };
      }

      const lead = await tx.crmLead.create({
        data: {
          id: createId('lead'),
          workspaceId,
          contactId: contact.id,
          name: contactName ?? contact.name,
          phone: phone || contact.phone,
          email: email || contact.email,
          source: details.channel,
          status: 'new',
          notes: needNote ?? null,
        },
      });
      await tx.conversation.updateMany({
        where: { id: conversationId, workspaceId },
        data: { leadId: lead.id },
      });
      const workspace = await tx.workspace.findUnique({
        where: { id: workspaceId },
        select: { owner: { select: { email: true } } },
      });
      return {
        leadId: lead.id,
        created: true,
        name: lead.name,
        status: lead.status,
        source: lead.source,
        ownerEmail: workspace?.owner.email?.trim() || undefined,
      };
    });
  }
}

export class AgentActivityRepository {
  private readonly db = getPrismaClient();

  /** Agent replies, handoffs and leads in the last `days` days. */
  async summary(workspaceId: WorkspaceId, days = 7, now: Date = new Date()): Promise<AgentActivity> {
    const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    const replies = await this.db.conversationMessage.findMany({
      where: {
        workspaceId,
        direction: 'outbound',
        time: { gte: since },
        metadata: { contains: '"author":"agent"' },
      },
      select: { conversationId: true, metadata: true },
    });
    const conversations = new Set<string>();
    const handedOff = new Set<string>();
    for (const reply of replies) {
      conversations.add(reply.conversationId);
      if (reply.metadata?.includes('"handoff":true')) handedOff.add(reply.conversationId);
    }
    const leads = await this.db.event.count({
      where: {
        workspaceId,
        type: 'lead.created',
        occurredAt: { gte: since },
        payload: { contains: '"by":"agent"' },
      },
    });
    return {
      days,
      conversations: conversations.size,
      replies: replies.length,
      handoffs: handedOff.size,
      leads,
    };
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
    handoffAt: Date | null;
    externalThreadKey: string;
    contactId: string;
    leadId: string | null;
    contact: { name: string; phone: string | null; email: string | null };
  };
  messages: AgentThreadMessage[];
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
