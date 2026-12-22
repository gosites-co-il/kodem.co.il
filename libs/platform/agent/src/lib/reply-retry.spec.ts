import {
  STUB_LLM_NAME,
  emptyBusinessKnowledge,
  type BusinessProfile,
  type MessagingSendResult,
  type NotificationPayload,
  type WorkspaceId,
} from '@kodem/contracts';
import type { AgentThread } from '@kodem/database';
import { ChannelAgentService, REPLY_RETRY_DELAYS_MS } from './channel-agent.service';

const ws = 'ws_1' as WorkspaceId;
const ref = { workspaceId: ws, conversationId: 'cnv_1', messageId: 'msg_1' };
const lastAttempt = REPLY_RETRY_DELAYS_MS.length;

const profile = {
  workspaceId: ws,
  name: 'מספרת דנה',
  services: [],
  products: [],
  phones: [],
  emails: [],
  addresses: [],
  knowledge: {
    ...emptyBusinessKnowledge(),
    openingHours: { value: { text: 'א׳–ה׳ 9–18' }, source: 'user', confidence: 1, verified: true },
  },
} as unknown as BusinessProfile;

type Message = AgentThread['messages'][number];

const inbound: Message = {
  id: 'msg_1',
  direction: 'inbound',
  body: 'מתי אתם פתוחים?',
  messageType: 'text',
  time: new Date(),
  metadata: {},
};

function setup(opts: {
  send?: () => Promise<MessagingSendResult>;
  append?: () => Promise<string>;
  notify?: () => Promise<void>;
  later?: Partial<Message>[];
} = {}) {
  const sent: string[] = [];
  const alerts: NotificationPayload[] = [];
  const events: { type: string; payload: Record<string, unknown> }[] = [];
  const service = new ChannelAgentService({
    settings: { find: async () => ({ enabled: true, channelModes: {}, handoffMessage: '' }) },
    threads: {
      loadThread: async () => ({
        conversation: {
          id: 'cnv_1',
          channel: 'whatsapp',
          agentStatus: 'active',
          handoffAt: null,
          externalThreadKey: 'pn_1:972521234567',
          contactId: 'ctc_1',
          leadId: null,
        },
        messages: [inbound, ...(opts.later ?? []).map((m, i) => ({ ...inbound, id: `later_${i}`, ...m }))],
      }),
      hasReplyTo: async () => false,
      countAgentRepliesSince: async () => 0,
      appendAgentReply: opts.append ?? (async () => 'msg_reply'),
      setStatus: async () => true,
    },
    profiles: { findByWorkspace: async () => profile },
    reports: { findByWorkspace: async () => null },
    leads: { capture: async () => null, ownerEmail: async () => 'owner@example.test' },
    notify: async (payload) => {
      await opts.notify?.();
      alerts.push(payload);
    },
    send: async (_w, _c, _to, body) => {
      sent.push(body);
      return opts.send ? opts.send() : { success: true, messageId: 'wamid.1' };
    },
    llm: { name: STUB_LLM_NAME, complete: async () => '' },
    usage: { assertAndTrack: jest.fn() },
    emit: async (event) => {
      events.push(event);
    },
    env: {},
  });
  return { service, sent, alerts, events };
}

const sendFails = async (): Promise<MessagingSendResult> => ({ success: false, message: 'Meta 500' });

describe('ChannelAgentService.processInbound', () => {
  let consoleError: jest.SpyInstance;
  beforeEach(() => {
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => consoleError.mockRestore());

  it('returns the reply outcome when the send works', async () => {
    const t = setup();
    expect(await t.service.processInbound(ref, 0)).toMatchObject({ status: 'replied' });
  });

  it('asks for a later retry when the send fails, without alerting the owner yet', async () => {
    const t = setup({ send: sendFails });
    expect(await t.service.processInbound(ref, 0)).toEqual({
      status: 'retry',
      delayMs: REPLY_RETRY_DELAYS_MS[0],
      error: 'Meta 500',
    });
    expect(t.alerts).toEqual([]);
    expect(t.events).toEqual([]);
  });

  it('waits longer before each retry', async () => {
    const delays: number[] = [];
    for (let attempt = 0; attempt < lastAttempt; attempt++) {
      const out = await setup({ send: sendFails }).service.processInbound(ref, attempt);
      if (out.status === 'retry') delays.push(out.delayMs);
    }
    expect(delays).toEqual([10_000, 60_000, 300_000]);
  });

  it('gives up after the last retry, tells the owner and records message.failed', async () => {
    const t = setup({ send: sendFails });
    expect(await t.service.processInbound(ref, lastAttempt)).toEqual({ status: 'failed', error: 'Meta 500' });
    expect(t.alerts).toHaveLength(1);
    expect(t.alerts[0]).toMatchObject({
      to: 'owner@example.test',
      subject: 'לקוח לא קיבל תשובה: השליחה נכשלה',
      data: { conversationId: 'cnv_1', channel: 'whatsapp', message: 'מתי אתם פתוחים?' },
    });
    expect(t.events).toEqual([
      expect.objectContaining({
        type: 'message.failed',
        payload: expect.objectContaining({ conversationId: 'cnv_1', replyTo: 'msg_1', error: 'Meta 500' }),
      }),
    ]);
  });

  it('still reports the failure when the alert itself cannot be sent', async () => {
    const t = setup({
      send: sendFails,
      notify: async () => {
        throw new Error('mail down');
      },
    });
    expect(await t.service.processInbound(ref, lastAttempt)).toEqual({ status: 'failed', error: 'Meta 500' });
    expect(t.events.map((e) => e.type)).toEqual(['message.failed']);
  });

  it('never sends again when the reply went out but saving it failed', async () => {
    const t = setup({
      append: async () => {
        throw new Error('db down');
      },
    });
    expect(await t.service.processInbound(ref, 0)).toEqual({ status: 'failed', error: 'db down' });
    expect(t.sent).toHaveLength(1);
    expect(t.alerts).toEqual([]);
    expect(t.events).toEqual([]);
  });

  it('does not answer on a retry when a person already replied', async () => {
    const t = setup({ later: [{ direction: 'outbound', body: 'פתוחים עד 18', metadata: {} }] });
    expect(await t.service.processInbound(ref, 1)).toEqual({ status: 'skipped', reason: 'already_replied' });
    expect(t.sent).toEqual([]);
  });

  it('still answers when the later outbound message is the agent answering an earlier one', async () => {
    const t = setup({ later: [{ direction: 'outbound', body: 'שלום', metadata: { author: 'agent' } }] });
    expect(await t.service.processInbound(ref, 0)).toMatchObject({ status: 'replied' });
  });
});
