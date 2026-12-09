import {
  handoffMessageFor,
  type AgentChannel,
  type AgentMessage,
  type AgentTurnResult,
  type EventType,
  type LLMProvider,
  type MessagingSendResult,
  type WorkspaceId,
} from '@kodem/contracts';
import {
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
import { UsageService } from '@kodem/platform/usage';
import { agentGate, type AgentGateReason } from './agent-gate';
import { agentBusinessFacts } from './business-facts';

/** Most agent replies in one conversation per hour; beyond it a human takes over. */
export const AGENT_MAX_REPLIES_PER_HOUR = 20;

export type AgentSender = (
  workspaceId: WorkspaceId,
  channel: AgentChannel,
  to: string,
  body: string,
) => Promise<MessagingSendResult>;

export type ChannelAgentOutcome =
  | { status: 'skipped'; reason: AgentGateReason | 'not_found' | 'not_inbound' | 'superseded' | 'already_replied' }
  | { status: 'replied'; handoff: boolean; grounded: boolean; messageId: string };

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
    send: async (workspaceId, channel, to, body) => {
      if (channel === 'telegram') return { success: false, message: 'Telegram is not connected yet' };
      return channels.sendMessaging(workspaceId, channel, { to, body });
    },
    llm: defaultLLMProvider,
    usage: new UsageService(),
    emit: (event) => bus.emit(event),
    env: process.env,
    now: () => new Date(),
  };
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

    const settings = await d.settings.find(workspaceId);
    const gate = agentGate({
      settings,
      channel: thread.conversation.channel,
      conversationStatus: thread.conversation.agentStatus,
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

    const replyId = await d.threads.appendAgentReply(workspaceId, conversationId, {
      body: result.reply,
      externalMessageId: sent.messageId,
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

    return { status: 'replied', handoff: result.handoff, grounded: result.grounded, messageId: replyId };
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
