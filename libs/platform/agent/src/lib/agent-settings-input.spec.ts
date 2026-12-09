import { effectiveAgentStatus, HANDOFF_EXPIRY_MS, type AgentSettings } from '@kodem/contracts';
import { InvalidAgentSettingsError, parseAgentSettingsInput } from './agent-settings-input';

const current: AgentSettings = { enabled: true, channelModes: { instagram: 'off' }, handoffMessage: '' };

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

describe('effectiveAgentStatus', () => {
  const now = new Date('2026-12-09T12:00:00Z');
  it('expires a handoff after two hours but never a take-over', () => {
    const old = new Date(now.getTime() - HANDOFF_EXPIRY_MS);
    expect(effectiveAgentStatus('handoff', old, now)).toBe('active');
    expect(effectiveAgentStatus('handoff', new Date(now.getTime() - 1000), now)).toBe('handoff');
    expect(effectiveAgentStatus('off', old, now)).toBe('off');
  });
});
