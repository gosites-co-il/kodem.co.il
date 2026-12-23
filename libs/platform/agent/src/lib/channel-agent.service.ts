import {
  effectiveAgentStatus,
  handoffMessageFor,
  isAgentChannel,
  type AgentChannel,
  type AgentMessage,
  type AgentSettings,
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
  ConversationAgentRepository,
  PrismaEventStore,
  betterName,
  isPlaceholderName,
  type AgentThread,
  type AgentThreadMessage,
} from '@kodem/database';
import {
  AgentEngine,
  askForDetails,
  detailsReply,
  notAskedIn,
  readCustomerDetails,
  type CustomerDetail,
  type CustomerDetails,
} from '@kodem/engines/agent';
import { EVENT_TYPES, KodemEventBus } from '@kodem/events';
import { defaultLLMProvider, withUsageMeter } from '@kodem/platform/ai';
import { ChannelService } from '@kodem/platform/channels';
import { MailRouter } from '@kodem/platform/notifications';
import { UsageService } from '@kodem/platform/usage';
import { agentKnowledge } from '@kodem/workspace/bkm';
import { agentGate, type AgentGateReason } from './agent-gate';
import { customerDetailsEmail, handoffEmail, newLeadEmail, unansweredEmail } from './owner-emails';

/** Most agent replies in one conversation per hour; beyond it a human takes over. */
export const AGENT_MAX_REPLIES_PER_HOUR = 20;

/** Wait before each retry of a reply that could not be sent. After the last one the owner is told. */
export const REPLY_RETRY_DELAYS_MS: readonly number[] = [10_000, 60_000, 300_000];

/** After this many stops in the middle of the same message, the owner is told instead of trying again. */
export const MAX_INTERRUPTIONS = 3;

/** An interrupted message older than this is not answered automatically: the owner is told. */
const MAX_LATE_REPLY_MS = 60 * 60_000;

/** The customer already got the reply; only the bookkeeping failed. Must not be retried. */
class AfterSendError extends Error {}

/** The worker stopped in the middle and answering now is not safe, so a person should look. */
class InterruptedReplyError extends Error {}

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

/** What is known about earlier attempts that stopped in the middle. */
export interface ReplyRecovery {
  interruptions?: number;
  /** The last attempt got as far as sending, so the customer may have the reply. */
  sendStarted?: boolean;
  /** Called right before the reply goes out. */
  onSending?: () => Promise<void>;
}

type Deps = {
  settings: Pick<AgentSettingsRepository, 'find'>;
  threads: Pick<
    ConversationAgentRepository,
    'loadThread' | 'hasReplyTo' | 'countAgentRepliesSince' | 'appendAgentReply' | 'setStatus'
  >;
  profiles: Pick<BusinessProfileRepository, 'findByWorkspace'>;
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
  const { need, name, phone, email } = result.lead;
  return Boolean(need && (name || phone || email || channel === 'whatsapp'));
}

/** The parts of a reply that decide what happens after it was sent. */
type SavedReply = Pick<AgentTurnResult, 'handoff' | 'grounded' | 'lead'> & {
  /** Set when the customer left details the owner should hear about. */
  leftDetails?: CustomerDetails;
};

/** A reply to send, and the customer details it asks for. */
type ReplyPlan = AgentTurnResult & Pick<SavedReply, 'leftDetails'> & { askedDetails?: CustomerDetail[] };

/** What Kodem already knows about the customer. */
function knownDetails(thread: AgentThread): CustomerDetails {
  const { channel, contact, externalThreadKey } = thread.conversation;
  return {
    name: isPlaceholderName(contact.name) ? undefined : contact.name,
    phone: contact.phone || (channel === 'whatsapp' ? recipientFromThreadKey(externalThreadKey) : undefined),
    email: contact.email || undefined,
  };
}

const DETAILS: readonly CustomerDetail[] = ['name', 'phone', 'email'];

/** A single word is not a full name, so the agent still asks for one. */
function missingDetails(known: CustomerDetails): CustomerDetail[] {
  return DETAILS.filter((detail) => (detail === 'name' ? !known.name?.trim().includes(' ') : !known[detail]));
}

function askedDetails(message: AgentThreadMessage | undefined): CustomerDetail[] {
  if (message?.metadata['author'] !== 'agent') return [];
  const asked = message.metadata['askedDetails'];
  return Array.isArray(asked) ? DETAILS.filter((detail) => asked.includes(detail)) : [];
}

/**
 * The answer to a customer who gave the details the agent asked for in its last
 * message, or null when there are none in it.
 */
function planDetailsReply(thread: AgentThread, index: number): ReplyPlan | null {
  const earlier = thread.messages.slice(0, index);
  const lastReply = earlier.map((m) => m.direction).lastIndexOf('outbound');
  const asked = askedDetails(earlier[lastReply]);
  if (!asked.length) return null;
  // Quick messages are answered once, so read all of them.
  const texts = thread.messages.slice(lastReply + 1, index + 1).map((m) => m.body);
  const given = readCustomerDetails(texts, asked);
  if (!Object.keys(given).length) return null;
  const known = { ...knownDetails(thread), ...given };
  // Whatever they wrote as a name is accepted: do not insist on a full one.
  const missing = asked.filter((detail) => !given[detail]);
  return {
    reply: detailsReply(known.name, missing),
    answered: true,
    missingTopics: [],
    handoff: false,
    grounded: true,
    sources: [],
    lead: given,
    source: 'fallback',
    askedDetails: missing,
    // A phone is enough to call back, even if the rest never comes.
    leftDetails: given.phone || !missing.length ? known : undefined,
  };
}

/** Add a request for the missing details to a handoff message, once per conversation. */
function withDetailsRequest(result: AgentTurnResult, thread: AgentThread, index: number): ReplyPlan {
  if (!result.handoff) return result;
  const written = readCustomerDetails(
    thread.messages.slice(0, index + 1).filter((m) => m.direction === 'inbound').map((m) => m.body),
    ['phone', 'email'],
  );
  const plan = { ...result, lead: { ...result.lead, ...written } };
  if (thread.messages.some((m) => askedDetails(m).length > 0)) return plan;
  const known = knownDetails(thread);
  const missing = missingDetails({
    name: betterName(known.name ?? '', plan.lead.name) ?? known.name,
    phone: known.phone ?? plan.lead.phone,
    email: known.email ?? plan.lead.email,
  });
  if (!missing.length) return plan;
  const toAsk = notAskedIn(plan.reply, missing);
  const reply = toAsk.length ? `${plan.reply}\n\n${askForDetails(toAsk)}` : plan.reply;
  return { ...plan, reply, askedDetails: missing };
}

function savedLead(value: unknown): AgentTurnResult['lead'] {
  if (typeof value !== 'object' || value === null) return {};
  const lead = value as Record<string, unknown>;
  const text = (key: string) => (typeof lead[key] === 'string' ? (lead[key] as string) : undefined);
  return { name: text('name'), phone: text('phone'), email: text('email'), need: text('need') };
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
   * told, so a customer is never left waiting silently. The same holds when the
   * worker stopped in the middle and it is not safe to answer now.
   */
  async processInbound(
    ref: InboundMessageRef,
    failedAttempts: number,
    recovery: ReplyRecovery = {},
  ): Promise<InboundAttemptOutcome> {
    try {
      return await this.handleInbound(ref, recovery);
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Unknown error';
      if (err instanceof AfterSendError) return { status: 'failed', error };
      if (err instanceof InterruptedReplyError) {
        await this.reportUnanswered(ref, error, true);
        return { status: 'failed', error };
      }
      const delayMs = REPLY_RETRY_DELAYS_MS[failedAttempts];
      if (delayMs !== undefined) return { status: 'retry', delayMs, error };
      await this.reportUnanswered(ref, error);
      return { status: 'failed', error };
    }
  }

  async handleInbound(ref: InboundMessageRef, recovery: ReplyRecovery = {}): Promise<ChannelAgentOutcome> {
    const { workspaceId, conversationId, messageId } = ref;
    const d = this.deps;

    const thread = await d.threads.loadThread(workspaceId, conversationId);
    if (!thread) return { status: 'skipped', reason: 'not_found' };
    const index = thread.messages.findIndex((m) => m.id === messageId);
    const message = thread.messages[index];
    if (!message || message.direction !== 'inbound') return { status: 'skipped', reason: 'not_inbound' };

    const interruptions = recovery.interruptions ?? 0;
    if (interruptions > 0) {
      const resumed = await this.finishSavedReply(ref, thread, message.body);
      if (resumed) return resumed;
    }

    // Several quick messages: answer once, to the latest one.
    const newerInbound = thread.messages.slice(index + 1).some((m) => m.direction === 'inbound');
    if (newerInbound) return { status: 'skipped', reason: 'superseded' };

    // A person answered in the meantime (possible while a retry waits).
    const personReplied = thread.messages
      .slice(index + 1)
      .some((m) => m.direction === 'outbound' && m.metadata['author'] !== 'agent');
    if (personReplied) return { status: 'skipped', reason: 'already_replied' };

    if (interruptions > 0 && recovery.sendStarted) {
      throw new InterruptedReplyError('Stopped while sending; the reply may have been sent');
    }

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
    // A customer handed to a person may still leave the details that were asked for.
    const closed = 'reason' in gate ? gate.reason : null;
    const details = !closed || closed === 'conversation_handoff' ? planDetailsReply(thread, index) : null;
    if (closed && !details) return { status: 'skipped', reason: closed };
    const channel = thread.conversation.channel as AgentChannel;

    if (await d.threads.hasReplyTo(workspaceId, messageId)) {
      return { status: 'skipped', reason: 'already_replied' };
    }

    if (interruptions > MAX_INTERRUPTIONS) {
      throw new InterruptedReplyError(`Stopped ${interruptions} times while answering`);
    }
    if (interruptions > 0 && d.now().getTime() - message.time.getTime() > MAX_LATE_REPLY_MS) {
      throw new InterruptedReplyError('Stopped while answering; the message is too old to answer now');
    }

    // Once the agent is back in the conversation, a question gets a real answer.
    const useDetails = details && (closed || !message.body.includes('?'));
    const result: ReplyPlan = useDetails ? details : await this.answer(ref, thread, index, settings);

    const to = recipientFromThreadKey(thread.conversation.externalThreadKey);
    await recovery.onSending?.();
    const sent = await d.send(workspaceId, channel, to, result.reply);
    if (!sent.success) throw new Error(sent.message ?? 'Agent reply could not be sent');

    try {
      return await this.recordReply(ref, channel, to, message.body, result, sent.messageId, Boolean(thread.conversation.leadId));
    } catch (err) {
      throw new AfterSendError(err instanceof Error ? err.message : 'Recording the reply failed');
    }
  }

  private async answer(
    ref: InboundMessageRef,
    thread: AgentThread,
    index: number,
    settings: AgentSettings,
  ): Promise<ReplyPlan> {
    const message = thread.messages[index] as AgentThreadMessage;
    const earlier = thread.messages.slice(0, index);
    const result = await this.decide(ref, earlier, message, handoffMessageFor(settings), settings.approvedOnly);
    return withDetailsRequest(result, thread, index);
  }

  /**
   * The worker stopped after saving the reply: do what was left (handoff, lead,
   * telling the owner). Repeating a finished part is harmless.
   */
  private async finishSavedReply(
    ref: InboundMessageRef,
    thread: AgentThread,
    customerText: string,
  ): Promise<ChannelAgentOutcome | null> {
    const saved = thread.messages.find(
      (m) => m.direction === 'outbound' && m.metadata['author'] === 'agent' && m.metadata['replyTo'] === ref.messageId,
    );
    const { channel, externalThreadKey, leadId } = thread.conversation;
    if (!saved || !isAgentChannel(channel)) return null;
    const lead = savedLead(saved.metadata['lead']);
    const { name, phone, email } = knownDetails(thread);
    const result = {
      handoff: saved.metadata['handoff'] === true,
      grounded: saved.metadata['grounded'] === true,
      lead,
      leftDetails:
        saved.metadata['leftDetails'] === true
          ? { name: lead.name ?? name, phone: lead.phone ?? phone, email: lead.email ?? email }
          : undefined,
    };
    return this.followUpReply(ref, channel, recipientFromThreadKey(externalThreadKey), customerText, result, saved.id, Boolean(leadId));
  }

  /** Everything that follows a delivered reply: save it, emit, open the lead, tell the owner. */
  private async recordReply(
    ref: InboundMessageRef,
    channel: AgentChannel,
    to: string,
    customerText: string,
    result: ReplyPlan,
    externalMessageId: string | undefined,
    hasLead: boolean,
  ): Promise<ChannelAgentOutcome> {
    const { workspaceId, conversationId, messageId } = ref;

    const replyId = await this.deps.threads.appendAgentReply(workspaceId, conversationId, {
      body: result.reply,
      externalMessageId,
      metadata: {
        replyTo: messageId,
        grounded: result.grounded,
        handoff: result.handoff,
        sources: result.sources,
        missingTopics: result.missingTopics,
        lead: result.lead,
        askedDetails: result.askedDetails,
        leftDetails: Boolean(result.leftDetails),
      },
    });
    return this.followUpReply(ref, channel, to, customerText, result, replyId, hasLead);
  }

  private async followUpReply(
    ref: InboundMessageRef,
    channel: AgentChannel,
    to: string,
    customerText: string,
    result: SavedReply,
    replyId: string,
    hasLead: boolean,
  ): Promise<ChannelAgentOutcome> {
    const { workspaceId, conversationId, messageId } = ref;
    const d = this.deps;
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
    if (result.leftDetails && !leadCreated) await this.notifyDetails(ref, channel, result.leftDetails);

    return { status: 'replied', handoff: result.handoff, grounded: result.grounded, messageId: replyId, leadCreated };
  }

  /** The customer may be left without an answer: tell the owner and record it. Each part is best effort. */
  private async reportUnanswered(ref: InboundMessageRef, error: string, interrupted = false): Promise<void> {
    const { workspaceId, conversationId, messageId } = ref;
    const d = this.deps;
    const thread = await d.threads.loadThread(workspaceId, conversationId).catch(() => null);
    const threadChannel = thread?.conversation.channel;
    const channel = threadChannel && isAgentChannel(threadChannel) ? threadChannel : undefined;
    const customerText = thread?.messages.find((m) => m.id === messageId)?.body ?? '';
    try {
      const to = await d.leads.ownerEmail(workspaceId);
      if (to) {
        await d.notify(unansweredEmail(to, { workspaceId, conversationId, channel, message: customerText, interrupted, env: d.env }));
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
      const { workspaceId, conversationId } = ref;
      await this.deps.notify(
        handoffEmail(to, { workspaceId, conversationId, channel, message: customerText, env: this.deps.env }),
      );
    } catch (err) {
      console.error('[agent] handoff notification failed', err);
    }
  }

  /** Tell the owner how to reach a customer who is waiting. Best effort. */
  private async notifyDetails(ref: InboundMessageRef, channel: AgentChannel, details: CustomerDetails): Promise<void> {
    try {
      const to = await this.deps.leads.ownerEmail(ref.workspaceId);
      if (!to) return;
      const { workspaceId, conversationId } = ref;
      const { name = 'לקוח', phone, email } = details;
      await this.deps.notify(customerDetailsEmail(to, { workspaceId, conversationId, channel, name, phone, email, env: this.deps.env }));
    } catch (err) {
      console.error('[agent] customer details notification failed', err);
    }
  }

  /** Create the lead when it is ready, or keep filling an existing one. */
  private async captureLead(
    ref: InboundMessageRef,
    channel: AgentChannel,
    recipient: string,
    result: SavedReply,
    hasLead: boolean,
  ): Promise<boolean> {
    const d = this.deps;
    const details = {
      ...result.lead,
      phone: result.lead.phone ?? (channel === 'whatsapp' ? recipient : undefined),
    };
    const hasDetails = Boolean(details.name || details.need || details.phone || details.email);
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
        await d.notify(
          newLeadEmail(lead.ownerEmail, {
            workspaceId: ref.workspaceId,
            conversationId: ref.conversationId,
            channel,
            name: lead.name,
            need: details.need,
            phone: details.phone,
            email: details.email,
            waiting: result.handoff,
            env: d.env,
          }),
        );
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
    approvedOnly?: boolean,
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
    const { business, knowledge } = agentKnowledge(profile, { approvedOnly });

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
