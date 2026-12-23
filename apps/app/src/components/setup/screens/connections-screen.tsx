'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import type { ChannelCatalogItem, ConnectionCatalogItem, IntegrationId } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { api, isApiError } from '../../../lib/api';
import { can } from '../../../lib/auth/permissions';
import { useAuth } from '../../../providers/auth-provider';
import { IntegrationIcon } from '../../integrations/integration-icons';
import { rememberOAuthReturnTo } from '../../integrations/connections-catalog-view';
import { TelegramConnectDialog } from '../../integrations/telegram-connect-dialog';
import { WhatsAppSignupWizard } from '../../integrations/whatsapp-signup-wizard';
import { SetupHeadline, SetupNavButtons, SetupShell } from '../setup-shell';
import type { SetupScreenProps } from '../setup-journey';

/**
 * Channels the agent answers on first, then the official business source.
 * Instagram and Messenger need a page choice that does not exist here yet.
 */
const SETUP_INTEGRATIONS: { id: IntegrationId; name: string; why: string }[] = [
  { id: 'whatsapp', name: 'WhatsApp', why: 'כאן הסוכן יענה ללקוחות ויפתח לידים.' },
  { id: 'telegram', name: 'Telegram', why: 'בוט של העסק שעונה ללקוחות ופותח לידים.' },
  { id: 'google_business', name: 'Google Business', why: 'שעות ופרטים מעודכנים מהמקור הרשמי.' },
];

function linkedConnection(item: ConnectionCatalogItem | undefined) {
  if (!item) return undefined;
  const list = item.connections?.length ? item.connections : item.connection ? [item.connection] : [];
  return list.find((c) => c.status === 'connected' || c.status === 'inactive');
}

/** WhatsApp and Telegram are connected only when the agent can send through their channel. */
function channelWorks(channels: ChannelCatalogItem[], id: IntegrationId): boolean {
  if (id !== 'whatsapp' && id !== 'telegram') return true;
  const channel = channels.find((c) => c.type === id)?.channel;
  return channel?.status === 'connected' && channel.bindings.length > 0;
}

export function ConnectionsScreen({ advance, isSubmitting, error, goBack }: SetupScreenProps) {
  const { role } = useAuth();
  const canManage = can(role, 'connections:manage');
  const [catalog, setCatalog] = useState<ConnectionCatalogItem[] | null>(null);
  const [channels, setChannels] = useState<ChannelCatalogItem[]>([]);
  const [busy, setBusy] = useState<IntegrationId | null>(null);
  const [whatsappOpen, setWhatsappOpen] = useState(false);
  const [telegramOpen, setTelegramOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [connections, channelList] = await Promise.all([
        api.listConnectionsCatalog(),
        api.listChannelsCatalog(),
      ]);
      setChannels(channelList.catalog);
      setCatalog(connections.catalog);
    } catch {
      setCatalog([]);
    }
  }, []);

  useEffect(() => {
    void load();
    // Back from an OAuth redirect started on this screen.
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get('error');
    if (oauthError) setNotice(`החיבור לא הושלם (${oauthError}). אפשר לנסות שוב או להמשיך.`);
    if (params.has('connected') || oauthError) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [load]);

  const linked = (id: IntegrationId) => linkedConnection(catalog?.find((c) => c.integrationId === id));
  const connectedIds = SETUP_INTEGRATIONS.filter((i) => linked(i.id) && channelWorks(channels, i.id)).map(
    (i) => i.id,
  );

  async function connect(id: IntegrationId) {
    if (id === 'whatsapp') {
      setWhatsappOpen(true);
      return;
    }
    if (id === 'telegram') {
      setTelegramOpen(true);
      return;
    }
    setBusy(id);
    setNotice(null);
    try {
      const result = await api.connectIntegration(id);
      if (result.code === 'oauth_redirect' && result.authorizeUrl) {
        rememberOAuthReturnTo(window.location.pathname);
        window.location.assign(result.authorizeUrl);
        return;
      }
      if (!result.success) setNotice(result.message ?? 'החיבור עדיין לא זמין');
      await load();
    } catch (err) {
      setNotice(isApiError(err) ? err.message : 'החיבור נכשל');
    } finally {
      setBusy(null);
    }
  }

  function finish() {
    void advance('connections', {
      connections: {
        connected: connectedIds,
        skipped: SETUP_INTEGRATIONS.map((i) => i.id).filter((id) => !connectedIds.includes(id)),
      },
    });
  }

  return (
    <SetupShell centered={false}>
      <SetupHeadline
        title="מחברים את הסוכן ללקוחות"
        subtitle="חברו את הערוצים שבהם לקוחות כותבים לכם. הסוכן לא יענה עד שתנסו אותו ותפעילו אותו בשלב הבא."
        compact
      />

      <TelegramConnectDialog
        open={telegramOpen}
        onOpenChange={setTelegramOpen}
        onConnected={(message) => {
          setNotice(message);
          void load();
        }}
      />

      {whatsappOpen ? (
        <div className="space-y-3 rounded-xl border p-4">
          <WhatsAppSignupWizard
            canManage={canManage}
            connectionId={linked('whatsapp')?.id}
            onComplete={async () => {
              await load();
              setWhatsappOpen(false);
            }}
          />
          <Button variant="ghost" size="sm" onClick={() => setWhatsappOpen(false)}>
            חזרה לרשימה
          </Button>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {SETUP_INTEGRATIONS.map((integration) => {
            const connected = connectedIds.includes(integration.id);
            return (
              <li
                key={integration.id}
                className="flex items-center justify-between gap-4 rounded-xl border bg-card p-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-md border bg-background p-1.5">
                    <IntegrationIcon id={integration.id} className="size-6" />
                  </div>
                  <div className="min-w-0 text-start">
                    <p className="font-medium">{integration.name}</p>
                    <p className="text-sm text-muted-foreground">{integration.why}</p>
                  </div>
                </div>
                {catalog === null ? (
                  <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="טוען" />
                ) : connected ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-emerald-700">
                    <Check className="size-4" aria-hidden />
                    מחובר
                  </span>
                ) : (
                  <Button
                    size="sm"
                    variant={integration.id === 'whatsapp' ? 'default' : 'outline'}
                    disabled={!canManage || busy !== null || isSubmitting}
                    onClick={() => void connect(integration.id)}
                  >
                    {busy === integration.id ? <Loader2 className="size-4 animate-spin" aria-hidden /> : linked(integration.id) ? 'השלמת החיבור' : 'חיבור'}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!canManage ? (
        <p className="mt-3 text-sm text-muted-foreground">רק בעלי הרשאת ניהול יכולים לחבר ערוצים.</p>
      ) : null}
      {notice ? <p className="mt-3 text-sm text-amber-700">{notice}</p> : null}
      {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}

      <SetupNavButtons
        continueDisabled={isSubmitting || busy !== null}
        continueLabel={isSubmitting ? 'שומר…' : connectedIds.length ? 'המשך' : 'דילוג והמשך'}
        onContinue={finish}
        onBack={() => void goBack('connections')}
        backDisabled={isSubmitting}
      />
    </SetupShell>
  );
}
