import {
  DEFAULT_HANDOFF_MESSAGE,
  defaultAgentSettings,
  handoffMessageFor,
  parseChannelModes,
  type AgentSettings,
} from '@kodem/contracts';
import { agentAutoReplyAllowed, agentGate } from './agent-gate';

const on: AgentSettings = { enabled: true, channelModes: {}, handoffMessage: '' };

describe('agentGate', () => {
  it('replies on an enabled workspace and active conversation', () => {
    expect(agentGate({ settings: on, channel: 'whatsapp', conversationStatus: 'active', env: {} })).toEqual({ reply: true });
  });

  it('keeps the agent off for workspaces without settings', () => {
    expect(
      agentGate({ settings: defaultAgentSettings(), channel: 'whatsapp', conversationStatus: 'active', env: {} }),
    ).toEqual({ reply: false, reason: 'workspace_off' });
  });

  it('respects channel modes, non-agent channels and conversation state', () => {
    const settings = { ...on, channelModes: { instagram: 'off' as const } };
    expect(agentGate({ settings, channel: 'instagram', conversationStatus: 'active', env: {} })).toMatchObject({ reason: 'channel_off' });
    expect(agentGate({ settings, channel: 'email', conversationStatus: 'active', env: {} })).toMatchObject({ reason: 'channel_off' });
    expect(agentGate({ settings, channel: 'whatsapp', conversationStatus: 'handoff', env: {} })).toMatchObject({ reason: 'conversation_handoff' });
  });

  it('stops everything with the kill switch', () => {
    expect(agentAutoReplyAllowed({ AGENT_AUTO_REPLY: 'off' })).toBe(false);
    expect(agentAutoReplyAllowed({})).toBe(true);
    expect(agentGate({ settings: on, channel: 'whatsapp', conversationStatus: 'active', env: { AGENT_AUTO_REPLY: 'false' } })).toMatchObject({ reason: 'kill_switch' });
  });
});

describe('settings helpers', () => {
  it('parses stored channel modes defensively', () => {
    expect(parseChannelModes('{"whatsapp":"off","email":"auto","telegram":"maybe"}')).toEqual({ whatsapp: 'off' });
    expect(parseChannelModes('not json')).toEqual({});
  });

  it('falls back to the default handoff message', () => {
    expect(handoffMessageFor(on)).toBe(DEFAULT_HANDOFF_MESSAGE);
    expect(handoffMessageFor({ ...on, handoffMessage: ' נחזור אליכם ' })).toBe('נחזור אליכם');
  });
});
