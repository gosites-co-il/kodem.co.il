import type { ConnectionActionResult, WorkspaceChannel } from '@kodem/contracts';
import { openWhatsAppChannel } from './whatsapp-channel';

function connected(id: string, metadata: Record<string, unknown> = { phoneNumberId: '111' }) {
  return {
    success: true,
    code: 'ok',
    connection: { id, integrationId: 'whatsapp', status: 'connected', metadata },
  } as unknown as ConnectionActionResult;
}

function channel(status: string, connectionIds: string[]) {
  return {
    status,
    bindings: connectionIds.map((connectionId, i) => ({ connectionId, isPrimary: i === 0 })),
  } as unknown as WorkspaceChannel;
}

function setup(current: WorkspaceChannel | null, live: string[] = []) {
  const configured: string[] = [];
  return {
    configured,
    port: {
      current: async () => current,
      isLive: async (id: string) => live.includes(id),
      configure: async (id: string) => {
        configured.push(id);
      },
    },
  };
}

describe('openWhatsAppChannel', () => {
  it('opens the channel for the first connected number', async () => {
    const { port, configured } = setup(null);
    const result = await openWhatsAppChannel(port, connected('c1'));
    expect(configured).toEqual(['c1']);
    expect(result.success).toBe(true);
  });

  it('opens it again after the channel was disconnected or its connection deleted', async () => {
    for (const current of [channel('not_configured', []), channel('connected', []), channel('connected', ['gone'])]) {
      const { port, configured } = setup(current);
      await openWhatsAppChannel(port, connected('c2'));
      expect(configured).toEqual(['c2']);
    }
  });

  it('keeps a channel that already works through another connection', async () => {
    const { port, configured } = setup(channel('connected', ['c1']), ['c1']);
    await openWhatsAppChannel(port, connected('c2'));
    expect(configured).toEqual([]);
  });

  it('does nothing when the channel already uses this connection', async () => {
    const { port, configured } = setup(channel('connected', ['c1']), ['c1']);
    await openWhatsAppChannel(port, connected('c1'));
    expect(configured).toEqual([]);
  });

  it('waits when no number was chosen or connecting failed', async () => {
    const { port, configured } = setup(null);
    await openWhatsAppChannel(port, connected('c1', {}));
    await openWhatsAppChannel(port, { ...connected('c1'), success: false });
    expect(configured).toEqual([]);
  });

  it('reports a failure when the channel could not be opened', async () => {
    const { port } = setup(null);
    port.configure = async () => {
      throw new Error('db down');
    };
    const result = await openWhatsAppChannel(port, connected('c1'));
    expect(result.success).toBe(false);
    expect(result.connection?.id).toBe('c1');
  });
});
