import { effectiveAgentStatus, HANDOFF_EXPIRY_MS, type AgentSettings } from '@kodem/contracts';
import { AgentNotTriedError, InvalidAgentSettingsError, parseAgentSettingsInput } from './agent-settings-input';

const current: AgentSettings = { enabled: true, tried: true, channelModes: { instagram: 'off' }, handoffMessage: '' };

describe('parseAgentSettingsInput', () => {
  it('keeps fields that were not sent', () => {
    expect(parseAgentSettingsInput({ enabled: false }, current)).toEqual({ ...current, enabled: false });
  });

  it('merges channel modes and drops unknown channels', () => {
    const next = parseAgentSettingsInput({ channelModes: { whatsapp: 'off', email: 'auto', instagram: 'auto' } }, current);
    expect(next.channelModes).toEqual({ whatsapp: 'off', instagram: 'auto' });
  });

  it('trims the handoff message and rejects bad input', () => {
    expect(parseAgentSettingsInput({ handoffMessage: '  נחזור אליכם  ' }, current).handoffMessage).toBe('נחזור אליכם');
    expect(() => parseAgentSettingsInput({ handoffMessage: 'א'.repeat(501) }, current)).toThrow(InvalidAgentSettingsError);
    expect(() => parseAgentSettingsInput({ enabled: 'yes' }, current)).toThrow(InvalidAgentSettingsError);
    expect(() => parseAgentSettingsInput(null, current)).toThrow(InvalidAgentSettingsError);
  });
});

describe('turning the agent on', () => {
  const off: AgentSettings = { enabled: false, tried: false, channelModes: {}, handoffMessage: '' };

  it('is refused until the owner tried the agent', () => {
    expect(() => parseAgentSettingsInput({ enabled: true }, off)).toThrow(AgentNotTriedError);
  });

  it('works once the owner tried the agent', () => {
    expect(parseAgentSettingsInput({ enabled: true }, { ...off, tried: true }).enabled).toBe(true);
  });

  it('never blocks other settings or turning the agent off', () => {
    expect(parseAgentSettingsInput({ handoffMessage: 'נחזור' }, off).handoffMessage).toBe('נחזור');
    expect(parseAgentSettingsInput({ enabled: false }, off).enabled).toBe(false);
  });

  it('ignores a "tried" flag sent by the client', () => {
    expect(() => parseAgentSettingsInput({ enabled: true, tried: true }, off)).toThrow(AgentNotTriedError);
  });
});

describe('effectiveAgentStatus', () => {
  const now = new Date('2026-12-09T12:00:00Z');
  it('expires a handoff after two hours but never a take-over', () => {
    const old = new Date(now.getTime() - HANDOFF_EXPIRY_MS);
    expect(effectiveAgentStatus('handoff', old, now)).toBe('active');
    expect(effectiveAgentStatus('handoff', new Date(now.getTime() - 1000), now)).toBe('handoff');
    expect(effectiveAgentStatus('off', old, now)).toBe('off');
  });
});
