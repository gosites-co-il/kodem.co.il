import type { WorkspaceConnection } from '@kodem/contracts';
import {
  ConnectionCredentialRepository,
  WorkspaceConnectionRepository,
} from '@kodem/database';
import { ConnectionCredentialsStore } from './credentials-store';
import { ProviderAccess, ProviderAccessService } from './provider-access.service';

const WABA = '777';

function access(
  provider: string,
  integrationId: string,
  credentials: Record<string, string>,
  rest: Partial<WorkspaceConnection> = {},
): ProviderAccess {
  return {
    connection: {
      id: `conn_${integrationId}`,
      provider,
      integrationId,
      externalAccountId: 'acct',
      metadata: null,
      ...rest,
    } as WorkspaceConnection,
    credentials,
  };
}

describe('ProviderAccessService', () => {
  const service = new ProviderAccessService();
  let calls: string[];
  let bodies: string[];
  let respond: (call: string) => { status?: number; body?: unknown };
  let accountInUse: jest.SpyInstance;
  let wabaInUse: jest.SpyInstance;
  let logged: jest.SpyInstance;

  beforeEach(() => {
    calls = [];
    bodies = [];
    respond = () => ({ body: { ok: true, result: true, success: true } });
    jest.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
      const { hostname, pathname } = new URL(String(url));
      const call = `${init?.method ?? 'GET'} ${hostname}${pathname}`;
      calls.push(call);
      bodies.push(String(init?.body ?? ''));
      const { status = 200, body = {} } = respond(call);
      return new Response(JSON.stringify(body), { status });
    });
    accountInUse = jest
      .spyOn(WorkspaceConnectionRepository.prototype, 'isExternalAccountInUse')
      .mockResolvedValue(false);
    wabaInUse = jest
      .spyOn(WorkspaceConnectionRepository.prototype, 'isWhatsAppAccountInUse')
      .mockResolvedValue(false);
    logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  const telegram = access('telegram', 'telegram', { botToken: '1:abc' });
  const webhookAt = (url: string) => (call: string) => ({
    body: { ok: true, result: call.endsWith('getWebhookInfo') ? { url } : true },
  });

  it('removes a Telegram webhook that points at this connection', async () => {
    respond = webhookAt('https://x/api/channels/telegram/conn_telegram/webhook');
    await service.release([telegram]);
    expect(calls[1]).toContain('/deleteWebhook');
  });

  it('leaves a Telegram webhook that now belongs to another connection', async () => {
    respond = webhookAt('https://x/api/channels/telegram/conn_other/webhook');
    await service.release([telegram]);
    expect(calls).toHaveLength(1);
  });

  it('revokes Google with the refresh token, once per account', async () => {
    const creds = { accessToken: 'a', refreshToken: 'r' };
    await service.release([
      access('google', 'google_sheets', creds),
      access('google', 'google_analytics', creds),
    ]);
    expect(calls).toEqual(['POST oauth2.googleapis.com/revoke']);
    expect(bodies[0]).toBe('token=r');
  });

  it('treats an already invalid Google token as revoked', async () => {
    respond = () => ({ status: 400, body: { error: 'invalid_token' } });
    await service.release([access('google', 'google_sheets', { accessToken: 'a' })]);
    expect(logged).not.toHaveBeenCalled();
  });

  it.each(['google', 'meta'])(
    'keeps a %s grant another connection still uses',
    async (provider) => {
      accountInUse.mockResolvedValue(true);
      await service.release([access(provider, 'facebook', { accessToken: 'a' })]);
      expect(calls).toEqual([]);
    },
  );

  it.each(['facebook', 'instagram'])('revokes the Meta grant of %s', async (id) => {
    await service.release([access('meta', id, { accessToken: 'a' })]);
    expect(calls).toEqual(['DELETE graph.facebook.com/v21.0/acct/permissions']);
  });

  it('unsubscribes WhatsApp before revoking the user grant', async () => {
    respond = (call) =>
      call.endsWith('/me') ? { body: { id: 'acct' } } : { body: { success: true } };
    await service.release([
      access('meta', 'whatsapp', { accessToken: 'a' }, { metadata: { wabaId: WABA } }),
    ]);
    expect(calls).toEqual([
      `DELETE graph.facebook.com/v21.0/${WABA}/subscribed_apps`,
      'GET graph.facebook.com/v21.0/me',
      'DELETE graph.facebook.com/v21.0/acct/permissions',
    ]);
  });

  it('only unsubscribes an Embedded Signup WhatsApp account', async () => {
    respond = () => ({ body: { id: 'system_user' } });
    await service.release([
      access('meta', 'whatsapp', { accessToken: 'a' }, {
        externalAccountId: WABA,
        metadata: { wabaId: WABA },
      }),
    ]);
    expect(calls.filter((c) => c.startsWith('DELETE'))).toEqual([
      `DELETE graph.facebook.com/v21.0/${WABA}/subscribed_apps`,
    ]);
  });

  it('keeps a WhatsApp subscription another connection still uses', async () => {
    wabaInUse.mockResolvedValue(true);
    accountInUse.mockResolvedValue(true);
    await service.release([
      access('meta', 'whatsapp', { accessToken: 'a' }, { metadata: { wabaId: WABA } }),
    ]);
    expect(calls).toEqual([]);
  });

  it('logs a provider failure without throwing, leaking or stopping the rest', async () => {
    respond = (call) => ({ status: call.includes('google') ? 200 : 500 });
    await service.release([
      access('meta', 'facebook', { accessToken: 'secret-token' }),
      access('google', 'google_sheets', { accessToken: 'g' }),
    ]);
    expect(calls).toContain('POST oauth2.googleapis.com/revoke');
    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logged.mock.calls)).not.toContain('secret-token');
  });

  it('skips credentials it cannot read', async () => {
    const good = new ConnectionCredentialsStore().encrypt({ botToken: 't' }).ciphertext;
    jest
      .spyOn(ConnectionCredentialRepository.prototype, 'findCiphertext')
      .mockResolvedValueOnce('broken')
      .mockResolvedValueOnce(good);
    const captured = await service.capture([telegram.connection, telegram.connection]);
    expect(captured.map((c) => c.credentials)).toEqual([{ botToken: 't' }]);
  });
});
