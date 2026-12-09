import {
  DEFAULT_HANDOFF_MESSAGE,
  STUB_LLM_NAME,
  emptyBusinessKnowledge,
  type AgentSettings,
  type BusinessProfile,
  type WorkspaceId,
} from '@kodem/contracts';
import type { AgentThread } from '@kodem/database';
import {
  AGENT_MAX_REPLIES_PER_HOUR,
  ChannelAgentService,
  recipientFromThreadKey,
} from './channel-agent.service';

const ws = 'ws_1' as WorkspaceId;
const on: AgentSettings = { enabled: true, channelModes: {}, handoffMessage: '' };

const profile = {
  workspaceId: ws,
  name: 'מספרת דנה',
  services: ['תספורת'],
  products: [],
  phones: ['03-5555555'],
  emails: [],
  addresses: [],
  knowledge: {
    ...emptyBusinessKnowledge(),
    openingHours: { value: { text: 'א׳–ה׳ 9–18' }, source: 'user', confidence: 1, verified: true },
  },
} as unknown as BusinessProfile;

function thread(messages: Partial<AgentThread['messages'][number]>[], agentStatus: AgentThread['conversation']['agentStatus'] = 'active'): AgentThread {
  return {
    conversation: {
      id: 'cnv_1',
      channel: 'whatsapp',
      agentStatus,
      externalThreadKey: 'pn_1:972521234567',
      contactId: 'ctc_1',
      leadId: null,
    },
    messages: messages.map((m, i) => ({
      id: `msg_${i + 1}`,
      direction: 'inbound',
      body: '',
      messageType: 'text',
      time: new Date(),
      metadata: {},
      ...m,
    })),
  };
}

function setup(opts: { thread: AgentThread; settings?: AgentSettings; replied?: boolean; recent?: number; env?: NodeJS.ProcessEnv }) {
  const sent: { to: string; body: string }[] = [];
  const appended: Record<string, unknown>[] = [];
  const statuses: string[] = [];
  const events: string[] = [];
  const service = new ChannelAgentService({
    settings: { find: async () => opts.settings ?? on },
    threads: {
      loadThread: async () => opts.thread,
      hasReplyTo: async () => opts.replied ?? false,
      countAgentRepliesSince: async () => opts.recent ?? 0,
      appendAgentReply: async (_w, _c, input) => {
        appended.push(input.metadata);
        return 'msg_reply';
      },
      setStatus: async (_w, _c, status) => {
        statuses.push(status);
        return true;
      },
    },
    profiles: { findByWorkspace: async () => profile },
    reports: { findByWorkspace: async () => null },
    send: async (_w, _c, to, body) => {
      sent.push({ to, body });
      return { success: true, messageId: 'wamid.1' };
    },
    llm: { name: STUB_LLM_NAME, complete: async () => '' },
    usage: { assertAndTrack: jest.fn() },
    emit: async (event) => {
      events.push(event.type);
    },
    env: opts.env ?? {},
  });
  return { service, sent, appended, statuses, events };
}

const ref = { workspaceId: ws, conversationId: 'cnv_1', messageId: 'msg_1' };

describe('ChannelAgentService', () => {
  it('answers a grounded question to the customer and records it', async () => {
    const t = setup({ thread: thread([{ body: 'מתי אתם פתוחים?' }]) });
    const out = await t.service.handleInbound(ref);
    expect(out).toMatchObject({ status: 'replied', handoff: false, grounded: true });
    expect(t.sent).toEqual([{ to: '972521234567', body: 'שעות הפעילות שלנו: א׳–ה׳ 9–18' }]);
    expect(t.appended[0]).toMatchObject({ replyTo: 'msg_1', grounded: true });
    expect(t.statuses).toEqual([]);
    expect(t.events).toEqual(['message.sent']);
  });

  it('sends the handoff message and hands off when it does not know', async () => {
    const t = setup({ thread: thread([{ body: 'יש לכם חניה?' }]) });
    const out = await t.service.handleInbound(ref);
    expect(out).toMatchObject({ status: 'replied', handoff: true });
    expect(t.sent[0]?.body).toBe(DEFAULT_HANDOFF_MESSAGE);
    expect(t.statuses).toEqual(['handoff']);
  });

  it('uses the workspace handoff text', async () => {
    const t = setup({ thread: thread([{ body: 'יש לכם חניה?' }]), settings: { ...on, handoffMessage: 'נחזור אליך' } });
    await t.service.handleInbound(ref);
    expect(t.sent[0]?.body).toBe('נחזור אליך');
  });

  it('hands voice notes and images to a person', async () => {
    const t = setup({ thread: thread([{ body: '', messageType: 'audio' }]) });
    await t.service.handleInbound(ref);
    expect(t.sent[0]?.body).toBe(DEFAULT_HANDOFF_MESSAGE);
  });

  it('stops after too many replies in an hour', async () => {
    const t = setup({ thread: thread([{ body: 'מתי אתם פתוחים?' }]), recent: AGENT_MAX_REPLIES_PER_HOUR });
    await t.service.handleInbound(ref);
    expect(t.sent[0]?.body).toBe(DEFAULT_HANDOFF_MESSAGE);
    expect(t.statuses).toEqual(['handoff']);
  });

  it.each([
    ['agent off', { thread: thread([{ body: 'היי' }]), settings: { ...on, enabled: false } }, 'workspace_off'],
    ['handed off', { thread: thread([{ body: 'היי' }], 'handoff') }, 'conversation_handoff'],
    ['kill switch', { thread: thread([{ body: 'היי' }]), env: { AGENT_AUTO_REPLY: 'off' } }, 'kill_switch'],
    ['already replied', { thread: thread([{ body: 'היי' }]), replied: true }, 'already_replied'],
    ['newer message', { thread: thread([{ body: 'היי' }, { body: 'מתי פתוחים?' }]) }, 'superseded'],
  ])('does not reply when %s', async (_name, opts, reason) => {
    const t = setup(opts);
    expect(await t.service.handleInbound(ref)).toEqual({ status: 'skipped', reason });
    expect(t.sent).toEqual([]);
  });

  it('reads the customer id from the thread key', () => {
    expect(recipientFromThreadKey('page_1:psid:2')).toBe('psid:2');
  });
});
