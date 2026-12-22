import {
  effectiveAgentStatus,
  handoffMessageFor,
  type AgentChannel,
  type AgentMessage,
  type AgentTurnResult,
  type EventType,
  type LLMProvider,
  type MessagingSendResult,
  type NotificationPayload,
  type WorkspaceId,
} from '@kodem/contracts';
import {
  AgentLeadRepository,
  AgentSettingsRepository,
  BusinessProfileRepository,
  BusinessReportRepository,
  ConversationAgentRepository,
  PrismaEventStore,
} from '@kodem/database';
import { AgentEngine } from '@kodem/engines/agent';
import { EVENT_TYPES, KodemEventBus } from '@kodem/events';
import { defaultLLMProvider, withUsageMeter } from '@kodem/platform/ai';
import { ChannelService } from '@kodem/platform/channels';
import { MailRouter } from '@kodem/platform/notifications';
import { UsageService } from '@kodem/platform/usage';
import { agentGate, type AgentGateReason } from './agent-gate';
import { agentBusinessFacts } from './business-facts';

/** Most agent replies in one conversation per hour; beyond it a human takes over. */
export const AGENT_MAX_REPLIES_PER_HOUR = 20;

/** Wait before each retry of a reply that could not be sent. After the last one the owner is told. */
export const REPLY_RETRY_DELAYS_MS: readonly number[] = [10_000, 60_000, 300_000];

/** The customer already got the reply; only the bookkeeping failed. Must not be retried. */
class AfterSendError extends Error {}

export type AgentSender = (
  workspaceId: WorkspaceId,
  channel: AgentChannel,
  to: string,
  body: string,
) => Promise<MessagingSendResult>;

export type ChannelAgentOutcome =
  | { status: 'skipped'; reason: AgentGateReason | 'not_found' | 'not_inbound' | 'superseded' | 'already_replied' }
  | { status: 'replied'; handoff: boolean; grounded: boolean; messageId: string; leadCreated: boolean };

/** What the worker should do with the event after one attempt to answer. */
export type InboundAttemptOutcome =
  | ChannelAgentOutcome
  | { status: 'retry'; delayMs: number; error: string }
  | { status: 'failed'; error: string };

export interface InboundMessageRef {
  workspaceId: WorkspaceId;
  conversationId: string;
  messageId: string;
}

type Deps = {
  settings: Pick<AgentSettingsRepository, 'find'>;
  threads: Pick<
    ConversationAgentRepository,
    'loadThread' | 'hasReplyTo' | 'countAgentRepliesSince' | 'appendAgentReply' | 'setStatus'
  >;
  profiles: Pick<BusinessProfileRepository, 'findByWorkspace'>;
  reports: Pick<BusinessReportRepository, 'findByWorkspace'>;
  send: AgentSender;
  leads: Pick<AgentLeadRepository, 'capture' | 'ownerEmail'>;
  notify: (payload: NotificationPayload) => Promise<void>;
  llm: LLMProvider;
  usage: Pick<UsageService, 'assertAndTrack'>;
  emit: (event: { type: EventType; workspaceId: WorkspaceId; payload: Record<string, unknown> }) => Promise<unknown>;
  env: NodeJS.ProcessEnv;
  now: () => Date;
};

function defaultDeps(): Deps {
  const channels = new ChannelService();
  const bus = new KodemEventBus(new PrismaEventStore());
  return {
    settings: new AgentSettingsRepository(),
    threads: new ConversationAgentRepository(),
    profiles: new BusinessProfileRepository(),
    reports: new BusinessReportRepository(),
    send: (workspaceId, channel, to, body) => channels.sendMessaging(workspaceId, channel, { to, body }),
    leads: new AgentLeadRepository(),
    notify: async (payload) => {
      await new MailRouter().deliver(payload);
    },
    llm: defaultLLMProvider,
    usage: new UsageService(),
    emit: (event) => bus.emit(event),
    env: process.env,
    now: () => new Date(),
  };
}

/**
 * A lead is worth creating once the customer said what they want and we can
 * reach them (WhatsApp always gives the phone), or when a human takes over.
 */
export function leadIsReady(
  result: Pick<AgentTurnResult, 'lead' | 'handoff'>,
  channel: string,
): boolean {
  if (result.handoff) return true;
  const { need, name, phone } = result.lead;
  return Boolean(need && (name || phone || channel === 'whatsapp'));
}

/** The customer's id in the channel: thread keys are "<account>:<customer>". */
export function recipientFromThreadKey(threadKey: string): string {
  const index = threadKey.indexOf(':');
  return index >= 0 ? threadKey.slice(index + 1) : threadKey;
}

/**
 * Answers a new inbound customer message in WhatsApp, Instagram or Messenger.
 * Runs in the worker for each message.received event. The agent replies only
 * with grounded answers; anything else gets the handoff message and the
 * conversation passes to a human.
 */
export class ChannelAgentService {
  private readonly deps: Deps;

  constructor(deps: Partial<Deps> = {}) {
    this.deps = { ...defaultDeps(), ...deps };
  }

  /**
   * One attempt to answer, given how many already failed. A failure before the
   * customer got the reply is retried later; after the last retry the owner is
   * told, so a customer is never left waiting silently.
   */
  async processInbound(ref: InboundMessageRef, failedAttempts: number): Promise<InboundAttemptOutcome> {
    try {
      return await this.handleInbound(ref);
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Unknown error';
      if (err instanceof AfterSendError) return { status: 'failed', error };
      const delayMs = REPLY_RETRY_DELAYS_MS[failedAttempts];
      if (delayMs !== undefined) return { status: 'retry', delayMs, error };
      await this.reportUnanswered(ref, error);
      return { status: 'failed', error };
    }
  }

  async handleInbound(ref: InboundMessageRef): Promise<ChannelAgentOutcome> {
    const { workspaceId, conversationId, messageId } = ref;
    const d = this.deps;

    const thread = await d.threads.loadThread(workspaceId, conversationId);
    if (!thread) return { status: 'skipped', reason: 'not_found' };
    const index = thread.messages.findIndex((m) => m.id === messageId);
    const message = thread.messages[index];
    if (!message || message.direction !== 'inbound') return { status: 'skipped', reason: 'not_inbound' };

    // Several quick messages: answer once, to the latest one.
    const newerInbound = thread.messages.slice(index + 1).some((m) => m.direction === 'inbound');
    if (newerInbound) return { status: 'skipped', reason: 'superseded' };

    // A person answered in the meantime (possible while a retry waits).
    const personReplied = thread.messages
      .slice(index + 1)
      .some((m) => m.direction === 'outbound' && m.metadata['author'] !== 'agent');
    if (personReplied) return { status: 'skipped', reason: 'already_replied' };

    const settings = await d.settings.find(workspaceId);
    const gate = agentGate({
      settings,
      channel: thread.conversation.channel,
      conversationStatus: effectiveAgentStatus(
        thread.conversation.agentStatus,
        thread.conversation.handoffAt,
        d.now(),
      ),
      env: d.env,
    });
    if ('reason' in gate) return { status: 'skipped', reason: gate.reason };
    const channel = thread.conversation.channel as AgentChannel;

    if (await d.threads.hasReplyTo(workspaceId, messageId)) {
      return { status: 'skipped', reason: 'already_replied' };
    }

    const handoffMessage = handoffMessageFor(settings);
    const result = await this.decide(ref, thread.messages.slice(0, index), message, handoffMessage);

    const to = recipientFromThreadKey(thread.conversation.externalThreadKey);
    const sent = await d.send(workspaceId, channel, to, result.reply);
    if (!sent.success) throw new Error(sent.message ?? 'Agent reply could not be sent');

    try {
      return await this.recordReply(ref, channel, to, message.body, result, sent.messageId, Boolean(thread.conversation.leadId));
    } catch (err) {
      throw new AfterSendError(err instanceof Error ? err.message : 'Recording the reply failed');
    }
  }

  /** Everything that follows a delivered reply: save it, emit, open the lead, tell the owner. */
  private async recordReply(
    ref: InboundMessageRef,
    channel: AgentChannel,
    to: string,
    customerText: string,
    result: AgentTurnResult,
    externalMessageId: string | undefined,
    hasLead: boolean,
  ): Promise<ChannelAgentOutcome> {
    const { workspaceId, conversationId, messageId } = ref;
    const d = this.deps;

    const replyId = await d.threads.appendAgentReply(workspaceId, conversationId, {
      body: result.reply,
      externalMessageId,
      metadata: {
        replyTo: messageId,
        grounded: result.grounded,
        handoff: result.handoff,
        sources: result.sources,
        missingTopics: result.missingTopics,
        lead: result.lead,
      },
    });
    if (result.handoff) await d.threads.setStatus(workspaceId, conversationId, 'handoff');

    await d.emit({
      type: EVENT_TYPES.MESSAGE_SENT,
      workspaceId,
      payload: {
        conversationId,
        messageId: replyId,
        replyTo: messageId,
        channel,
        author: 'agent',
        handoff: result.handoff,
      },
    });

    const leadCreated = await this.captureLead(ref, channel, to, result, hasLead);
    // The new-lead email already says a person is needed.
    if (result.handoff && !leadCreated) await this.notifyHandoff(ref, channel, customerText);

    return { status: 'replied', handoff: result.handoff, grounded: result.grounded, messageId: replyId, leadCreated };
  }

  /** All retries failed: tell the owner and record it. Each part is best effort. */
  private async reportUnanswered(ref: InboundMessageRef, error: string): Promise<void> {
    const { workspaceId, conversationId, messageId } = ref;
    const d = this.deps;
    const thread = await d.threads.loadThread(workspaceId, conversationId).catch(() => null);
    const channel = thread?.conversation.channel;
    const customerText = thread?.messages.find((m) => m.id === messageId)?.body ?? '';
    try {
      const to = await d.leads.ownerEmail(workspaceId);
      if (to) {
        await d.notify({
          type: 'system.notification',
          to,
          subject: 'לקוח לא קיבל תשובה: השליחה נכשלה',
          workspaceId,
          data: { channel, conversationId, message: customerText.slice(0, 300) },
        });
      }
    } catch (err) {
      console.error('[agent] unanswered-customer notification failed', err);
    }
    try {
      await d.emit({
        type: EVENT_TYPES.MESSAGE_FAILED,
        workspaceId,
        payload: { conversationId, replyTo: messageId, channel, author: 'agent', error },
      });
    } catch (err) {
      console.error('[agent] message.failed emit failed', err);
    }
  }

  /** Tell the owner a customer is waiting for a person. Best effort. */
  private async notifyHandoff(ref: InboundMessageRef, channel: AgentChannel, customerText: string): Promise<void> {
    try {
      const to = await this.deps.leads.ownerEmail(ref.workspaceId);
      if (!to) return;
      await this.deps.notify({
        type: 'system.notification',
        to,
        subject: 'לקוח מחכה לתשובה ממך',
        workspaceId: ref.workspaceId,
        data: {
          channel,
          conversationId: ref.conversationId,
          message: customerText.slice(0, 300),
        },
      });
    } catch (err) {
      console.error('[agent] handoff notification failed', err);
    }
  }

  /** Create the lead when it is ready, or keep filling an existing one. */
  private async captureLead(
    ref: InboundMessageRef,
    channel: AgentChannel,
    recipient: string,
    result: AgentTurnResult,
    hasLead: boolean,
  ): Promise<boolean> {
    const d = this.deps;
    const details = {
      ...result.lead,
      phone: result.lead.phone ?? (channel === 'whatsapp' ? recipient : undefined),
    };
    const hasDetails = Boolean(details.name || details.need || details.phone);
    if (hasLead ? !hasDetails : !leadIsReady(result, channel)) return false;

    const lead = await d.leads.capture(ref.workspaceId, ref.conversationId, { ...details, channel });
    if (!lead?.created) return false;

    await d.emit({
      type: EVENT_TYPES.LEAD_CREATED,
      workspaceId: ref.workspaceId,
      payload: { leadId: lead.leadId, name: lead.name, status: lead.status, source: lead.source, by: 'agent' },
    });
    if (lead.ownerEmail) {
      try {
        await d.notify({
          type: 'system.notification',
          to: lead.ownerEmail,
          subject: result.handoff ? `ליד חדש מחכה לך: ${lead.name}` : `ליד חדש מהסוכן: ${lead.name}`,
          workspaceId: ref.workspaceId,
          data: {
            name: lead.name,
            channel,
            leadId: lead.leadId,
            conversationId: ref.conversationId,
            need: details.need ?? '',
          },
        });
      } catch (err) {
        console.error('[agent] lead notification failed', err);
      }
    }
    return true;
  }

  private async decide(
    ref: InboundMessageRef,
    earlier: { direction: string; body: string; messageType: string }[],
    message: { body: string; messageType: string },
    handoffMessage: string,
  ): Promise<AgentTurnResult> {
    const d = this.deps;
    const handoff = (): AgentTurnResult => ({
      reply: handoffMessage,
      answered: false,
      missingTopics: [],
      handoff: true,
      grounded: false,
      sources: [],
      lead: {},
      source: 'fallback',
    });

    // Loop guard: a conversation that needs this many replies needs a person.
    const since = new Date(d.now().getTime() - 60 * 60 * 1000);
    const recent = await d.threads.countAgentRepliesSince(ref.workspaceId, ref.conversationId, since);
    if (recent >= AGENT_MAX_REPLIES_PER_HOUR) return handoff();

    // Images, voice notes and files go to a person.
    if (message.messageType !== 'text' || !message.body.trim()) return handoff();

    const profile = await d.profiles.findByWorkspace(ref.workspaceId);
    if (!profile) return handoff();
    const report = await d.reports.findByWorkspace(ref.workspaceId);
    const { business, knowledge } = agentBusinessFacts(profile, report);

    const history: AgentMessage[] = earlier
      .filter((m) => m.body.trim())
      .map((m) => ({ role: m.direction === 'inbound' ? 'customer' : 'agent', text: m.body }));

    const llm = withUsageMeter(d.llm, async () => {
      await d.usage.assertAndTrack({
        workspaceId: ref.workspaceId,
        metric: 'ai_requests',
        metadata: { feature: 'channel_agent' },
      });
    });

    return new AgentEngine(llm).reply({ business, knowledge, history, message: message.body }, handoffMessage);
  }
}
