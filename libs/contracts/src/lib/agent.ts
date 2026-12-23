import type { BusinessKnowledge, KnowledgeTopic } from './business-knowledge';
import type { PendingFact } from './profile';

/** One turn in a customer conversation with the business agent. */
export interface AgentMessage {
  role: 'customer' | 'agent';
  text: string;
}

/** What the agent knows about the business, besides the knowledge model. */
export interface AgentBusinessFacts {
  name: string;
  industry?: string;
  description?: string;
  services: string[];
  phones: string[];
  emails: string[];
  addresses: string[];
  website?: string;
  /** How to behave, approved by the owner. Never a source of facts. */
  instructions?: string;
}

export interface AgentTurnInput {
  business: AgentBusinessFacts;
  knowledge: BusinessKnowledge;
  /** Earlier turns, oldest first. */
  history: AgentMessage[];
  /** The customer's new message. */
  message: string;
}

/** Lead details the agent picked up from the conversation so far. */
export interface AgentLeadDetails {
  name?: string;
  phone?: string;
  email?: string;
  need?: string;
}

export interface AgentTurnResult {
  reply: string;
  /** False when the agent could not answer from what it knows. */
  answered: boolean;
  /** Knowledge topics the customer asked about that the agent lacks. */
  missingTopics: KnowledgeTopic[];
  /** The agent wants a human to take over. */
  handoff: boolean;
  lead: AgentLeadDetails;
  /**
   * The reply rests on facts Kodem actually has (or is a greeting/clarifying
   * question with no factual claim). Ungrounded replies are never sent to a
   * customer: the handoff message goes instead.
   */
  grounded: boolean;
  /** Knowledge the reply used, e.g. "openingHours", "faqs", "phones". */
  sources: string[];
  /** "ai" when the model answered, "fallback" for the keyword answerer. */
  source: 'ai' | 'fallback';
  /** Only in "try your agent": what it would have answered from facts that wait for approval. */
  unapproved?: { reply: string; facts: PendingFact[] };
}

/** Longest customer message the agent accepts. */
export const AGENT_MAX_MESSAGE_LENGTH = 1000;
/** Earlier turns passed to the agent. */
export const AGENT_MAX_HISTORY = 12;

// ---------------------------------------------------------------------------
// Agent in channels
// ---------------------------------------------------------------------------

/** Channels the agent can answer on. */
export const AGENT_CHANNELS = ['whatsapp', 'instagram', 'facebook_messenger', 'telegram'] as const;
export type AgentChannel = (typeof AGENT_CHANNELS)[number];

export type AgentChannelMode = 'auto' | 'off';

/** Per-conversation agent state: a human took over, or the agent is off for it. */
export type ConversationAgentStatus = 'active' | 'handoff' | 'off';

export interface AgentSettings {
  enabled: boolean;
  /** The owner has seen the agent answer. Required before turning it on. */
  tried?: boolean;
  /**
   * False only for agents that answered customers before approval was required:
   * they keep using unapproved facts until the owner has approved them.
   */
  approvedOnly?: boolean;
  channelModes: Partial<Record<AgentChannel, AgentChannelMode>>;
  /** Empty means DEFAULT_HANDOFF_MESSAGE. */
  handoffMessage: string;
}

/** Sent when the agent has no grounded answer. */
export const DEFAULT_HANDOFF_MESSAGE =
  'לא נמצא אצלי מידע מתאים לשאלה הזו. הפנייה הועברה לנציג אנושי שיחזור אליכם בהקדם.';

/**
 * Sent instead of the default when the customer asked for something, rather
 * than asked a question. It does not say that the business offers it.
 */
export const REQUEST_HANDOFF_MESSAGE =
  'תודה, רשמתי את הבקשה שלכם והעברתי אותה לנציג, שיבדוק ויחזור אליכם.';

/** Settings for a workspace with no stored row: the agent is off. */
export function defaultAgentSettings(): AgentSettings {
  return { enabled: false, tried: false, approvedOnly: true, channelModes: {}, handoffMessage: '' };
}

export function isAgentChannel(value: string): value is AgentChannel {
  return (AGENT_CHANNELS as readonly string[]).includes(value);
}

/** Defensive parse of the stored channel modes JSON. */
export function parseChannelModes(raw: unknown): AgentSettings['channelModes'] {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const modes: AgentSettings['channelModes'] = {};
  for (const [channel, mode] of Object.entries(value)) {
    if (isAgentChannel(channel) && (mode === 'auto' || mode === 'off')) modes[channel] = mode;
  }
  return modes;
}

/**
 * Whether the agent should answer on this channel. A channel with no explicit
 * mode follows the workspace switch.
 */
export function agentActiveOn(settings: AgentSettings, channel: string): boolean {
  if (!settings.enabled || !isAgentChannel(channel)) return false;
  return settings.channelModes[channel] !== 'off';
}

export function handoffMessageFor(settings: AgentSettings): string {
  return settings.handoffMessage.trim() || DEFAULT_HANDOFF_MESSAGE;
}

/** A handoff (agent could not answer, or the owner replied) lasts this long. */
export const HANDOFF_EXPIRY_MS = 2 * 60 * 60 * 1000;

/**
 * The conversation's agent state now: a handoff expires after
 * HANDOFF_EXPIRY_MS so the agent picks up new questions later; "off" (the
 * owner took over) lasts until the owner returns it to the agent.
 */
export function effectiveAgentStatus(
  status: ConversationAgentStatus,
  handoffAt: Date | null | undefined,
  now: Date = new Date(),
): ConversationAgentStatus {
  if (status === 'handoff' && handoffAt && now.getTime() - handoffAt.getTime() >= HANDOFF_EXPIRY_MS) {
    return 'active';
  }
  return status;
}

export function toConversationAgentStatus(value: string | null | undefined): ConversationAgentStatus {
  return value === 'handoff' || value === 'off' ? value : 'active';
}

/** What the channel agent did over a period (the dashboard shows 7 days). */
export interface AgentActivity {
  days: number;
  /** Customers (conversations) the agent answered at least once. */
  conversations: number;
  replies: number;
  /** Conversations the agent passed to a person. */
  handoffs: number;
  /** Leads the agent created. */
  leads: number;
}
