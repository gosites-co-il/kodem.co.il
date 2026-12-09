import { parseChannelModes, type AgentSettings } from '@kodem/contracts';

export const AGENT_HANDOFF_MESSAGE_MAX = 500;

export class InvalidAgentSettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidAgentSettingsError';
  }
}

/** Validate the owner's settings form. Missing fields keep their current value. */
export function parseAgentSettingsInput(body: unknown, current: AgentSettings): AgentSettings {
  if (typeof body !== 'object' || body === null) throw new InvalidAgentSettingsError('body');
  const input = body as Record<string, unknown>;
  const next: AgentSettings = { ...current, channelModes: { ...current.channelModes } };

  if (input['enabled'] !== undefined) {
    if (typeof input['enabled'] !== 'boolean') throw new InvalidAgentSettingsError('enabled');
    next.enabled = input['enabled'];
  }
  if (input['channelModes'] !== undefined) {
    next.channelModes = { ...next.channelModes, ...parseChannelModes(input['channelModes']) };
  }
  if (input['handoffMessage'] !== undefined) {
    if (typeof input['handoffMessage'] !== 'string') throw new InvalidAgentSettingsError('handoffMessage');
    const text = input['handoffMessage'].trim();
    if (text.length > AGENT_HANDOFF_MESSAGE_MAX) throw new InvalidAgentSettingsError('handoffMessage');
    next.handoffMessage = text;
  }
  return next;
}
