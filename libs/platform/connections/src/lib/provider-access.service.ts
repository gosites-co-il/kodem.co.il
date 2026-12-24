import type { WorkspaceConnection, WorkspaceId } from '@kodem/contracts';
import {
  ConnectionCredentialRepository,
  WorkspaceConnectionRepository,
} from '@kodem/database';
import {
  fetchMetaUserInfo,
  metaConnectionClientConfig,
  revokeGoogleToken,
  revokeMetaUserGrant,
  telegramDeleteWebhook,
  telegramGetWebhookUrl,
  unsubscribeWhatsAppWaba,
} from '@kodem/integrations';
import { ConnectionCredentialsStore } from './credentials-store';

/** What is needed to let go of a provider after our own rows are gone. */
export interface ProviderAccess {
  connection: WorkspaceConnection;
  credentials: Record<string, string>;
}

/**
 * Ends Kodem's access at the providers when connections are removed.
 *
 * Usage: `capture` before deleting the rows, `release` after. In that order a
 * failed delete never leaves a workspace whose connections are silently dead,
 * and "is this account still used?" only sees the connections that remain.
 */
export class ProviderAccessService {
  private readonly connections = new WorkspaceConnectionRepository();
  private readonly credentials = new ConnectionCredentialRepository();
  private readonly store = new ConnectionCredentialsStore();

  async captureWorkspace(workspaceId: WorkspaceId): Promise<ProviderAccess[]> {
    return this.capture(await this.connections.findByWorkspace(workspaceId));
  }

  async capture(connections: WorkspaceConnection[]): Promise<ProviderAccess[]> {
    const captured: ProviderAccess[] = [];
    for (const connection of connections) {
      const ciphertext = await this.credentials.findCiphertext(connection.id);
      if (!ciphertext) continue;
      try {
        captured.push({
          connection,
          credentials: this.store.decrypt(ciphertext),
        });
      } catch (err) {
        // Unreadable credentials must not block the removal itself.
        logFailure(connection, 'reading credentials', err);
      }
    }
    return captured;
  }

  /** Best effort: failures are logged and never thrown. */
  async release(captured: ProviderAccess[]): Promise<void> {
    // Message delivery first: it needs tokens that the second step revokes.
    await Promise.all(captured.map((access) => this.stopDelivery(access)));

    const accounts = new Map<string, ProviderAccess>();
    for (const access of captured) {
      const { provider, externalAccountId, id } = access.connection;
      accounts.set(`${provider}:${externalAccountId ?? id}`, access);
    }
    await Promise.all(
      [...accounts.values()].map((access) => this.revokeGrant(access)),
    );
  }

  private async stopDelivery(access: ProviderAccess): Promise<void> {
    const { connection, credentials } = access;
    try {
      if (connection.provider === 'telegram' && credentials['botToken']) {
        const url = await telegramGetWebhookUrl(credentials['botToken']);
        // The bot may have been connected again elsewhere since.
        if (url.includes(`/${encodeURIComponent(connection.id)}/`)) {
          await telegramDeleteWebhook(credentials['botToken']);
        }
        return;
      }
      if (connection.integrationId === 'whatsapp' && credentials['accessToken']) {
        const wabaId = await whatsAppAccountId(access);
        if (!wabaId) return;
        if (await this.connections.isWhatsAppAccountInUse(wabaId)) return;
        await unsubscribeWhatsAppWaba(credentials['accessToken'], wabaId);
      }
    } catch (err) {
      logFailure(connection, 'stopping message delivery', err);
    }
  }

  private async revokeGrant(access: ProviderAccess): Promise<void> {
    const { connection, credentials } = access;
    const { provider, externalAccountId } = connection;
    if (provider !== 'google' && provider !== 'meta') return;
    try {
      // A grant covers the whole account, so another connection may rely on it.
      if (
        !externalAccountId ||
        (await this.connections.isExternalAccountInUse(provider, externalAccountId))
      ) {
        return;
      }
      if (provider === 'google') {
        const token = credentials['refreshToken'] ?? credentials['accessToken'];
        if (token) await revokeGoogleToken(token);
        return;
      }
      const accessToken = credentials['accessToken'];
      if (!accessToken) return;
      // Embedded Signup tokens belong to the customer's business, not to a
      // user, and may serve its other WhatsApp accounts. Unsubscribing the
      // account is what ends access there.
      if (
        connection.integrationId === 'whatsapp' &&
        !(await isUserGrant(access))
      ) {
        return;
      }
      await revokeMetaUserGrant({
        userId: externalAccountId,
        accessToken,
        client: metaConnectionClientConfig(connection.integrationId),
      });
    } catch (err) {
      logFailure(connection, 'revoking access', err);
    }
  }
}

/** True when the token came from a person's login, not Embedded Signup. */
async function isUserGrant(access: ProviderAccess): Promise<boolean> {
  const me = await fetchMetaUserInfo(access.credentials['accessToken']);
  return me.id === access.connection.externalAccountId;
}

async function whatsAppAccountId(access: ProviderAccess): Promise<string | null> {
  const { metadata, externalAccountId } = access.connection;
  const wabaId = metadata?.['wabaId'];
  if (typeof wabaId === 'string' && wabaId) return wabaId;
  // Embedded Signup without a number yet keeps the account id only here.
  if (metadata?.['phoneNumberId'] || !externalAccountId) return null;
  return (await isUserGrant(access)) ? null : externalAccountId;
}

function logFailure(
  connection: WorkspaceConnection,
  step: string,
  err: unknown,
): void {
  console.error(
    `[connections] ${step} failed for ${connection.integrationId} ${connection.id}:`,
    err instanceof Error ? err.message : 'unknown error',
  );
}
