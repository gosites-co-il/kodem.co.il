import {
  agentActiveOn,
  type AgentSettings,
  type ConversationAgentStatus,
} from '@kodem/contracts';

/**
 * Global emergency switch: AGENT_AUTO_REPLY=off stops every automatic reply
 * in every workspace without a deploy. Anything else (or unset) allows it.
 */
export function agentAutoReplyAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = env['AGENT_AUTO_REPLY']?.trim().toLowerCase();
  return value !== 'off' && value !== 'false' && value !== '0';
}

export type AgentGateReason =
  | 'kill_switch'
  | 'workspace_off'
  | 'channel_off'
  | 'conversation_handoff'
  | 'conversation_off';

export type AgentGateDecision = { reply: true } | { reply: false; reason: AgentGateReason };

/** Whether the agent may answer a new inbound message in this conversation. */
export function agentGate(input: {
  settings: AgentSettings;
  channel: string;
  conversationStatus: ConversationAgentStatus;
  env?: NodeJS.ProcessEnv;
}): AgentGateDecision {
  if (!agentAutoReplyAllowed(input.env)) return { reply: false, reason: 'kill_switch' };
  if (!input.settings.enabled) return { reply: false, reason: 'workspace_off' };
  if (!agentActiveOn(input.settings, input.channel)) return { reply: false, reason: 'channel_off' };
  if (input.conversationStatus === 'handoff') return { reply: false, reason: 'conversation_handoff' };
  if (input.conversationStatus === 'off') return { reply: false, reason: 'conversation_off' };
  return { reply: true };
}
