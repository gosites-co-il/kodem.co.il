import { parseChannelModes, type AgentSettings } from '@kodem/contracts';

export const AGENT_HANDOFF_MESSAGE_MAX = 500;

export class InvalidAgentSettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidAgentSettingsError';
  }
}

/** The agent may answer customers only after the owner saw it answer. */
export class AgentNotTriedError extends Error {
  constructor() {
    super('The agent must be tried before it is turned on');
    this.name = 'AgentNotTriedError';
  }
}

/** Validate the owner's settings form. Missing fields keep their current value. */
export function parseAgentSettingsInput(body: unknown, current: AgentSettings): AgentSettings {
  if (typeof body !== 'object' || body === null) throw new InvalidAgentSettingsError('body');
  const input = body as Record<string, unknown>;
  const next: AgentSettings = { ...current, channelModes: { ...current.channelModes } };

  if (input['enabled'] !== undefined) {
    if (typeof input['enabled'] !== 'boolean') throw new InvalidAgentSettingsError('enabled');
    if (input['enabled'] && !current.enabled && !current.tried) throw new AgentNotTriedError();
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
