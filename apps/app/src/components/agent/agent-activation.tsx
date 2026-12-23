'use client';

import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { Button } from '@kodem/design-system/components/ui/button';
import Link from 'next/link';
import { ROUTES } from '../../lib/constants';
import { api, isApiError, type AgentSettingsView } from '../../lib/api';
import { can } from '../../lib/auth/permissions';
import { useAuth } from '../../providers/auth-provider';
import { AgentTryChat } from './agent-try-chat';

/**
 * "My first agent": the owner tries the agent and then turns it on. Nothing
 * else starts the automatic replies, not even connecting a channel.
 */
export function AgentActivation({
  businessName,
  hasChannel = true,
  inSetup = false,
}: {
  businessName?: string;
  hasChannel?: boolean;
  inSetup?: boolean;
}) {
  const { role } = useAuth();
  const [view, setView] = useState<AgentSettingsView | null>(null);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getAgentSettings()
      .then((next) => {
        if (cancelled) return;
        setView(next);
        if (next.settings.tried) setTried(true);
      })
      .catch((err) => {
        if (!cancelled) setError(isApiError(err) ? err.message : 'טעינת מצב הסוכן נכשלה');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function activate() {
    setSaving(true);
    setError(null);
    try {
      setView(await api.saveAgentSettings({ enabled: true }));
    } catch (err) {
      setError(isApiError(err) ? err.message : 'הפעלת הסוכן נכשלה');
    } finally {
      setSaving(false);
    }
  }

  const canActivate = can(role, 'workspace.settings.update');

  return (
    <div className="space-y-4">
      <AgentTryChat
        businessName={businessName}
        onReplied={() => setTried(true)}
        linkToKnowledge={!inSetup}
      />
      {view?.settings.enabled ? (
        <p className="flex items-center gap-2 text-sm font-medium" role="status">
          <Check className="size-4 shrink-0 text-primary" aria-hidden />
          {hasChannel
            ? 'הסוכן פעיל ועונה ללקוחות בערוצים המחוברים.'
            : 'הסוכן מופעל. הוא יתחיל לענות כשתחברו ערוץ.'}
        </p>
      ) : view ? (
        <div className="flex flex-col gap-3 rounded-lg border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            {!canActivate
              ? 'הסוכן כבוי. רק מי שמנהל את ההגדרות יכול להפעיל אותו.'
              : tried
                ? 'התשובות נראות טוב? הפעילו, והסוכן יענה ללקוחות אוטומטית.'
                : 'הסוכן כבוי. שלחו לו הודעה אחת לפחות כדי שאפשר יהיה להפעיל.'}
          </p>
          {canActivate ? (
            <Button
              type="button"
              className="shrink-0"
              disabled={!tried || saving}
              onClick={() => void activate()}
            >
              {saving ? 'מפעילים…' : 'הפעלת הסוכן'}
            </Button>
          ) : null}
        </div>
      ) : null}
      {view?.settings.enabled && view.settings.approvedOnly === false ? (
        <p className="rounded-lg border bg-card p-3 text-sm">
          הסוכן עונה גם מפרטים שעוד לא אישרתם. אחרי שתאשרו אותם, הוא יענה רק ממה שאישרתם.{' '}
          <Link href={ROUTES.workspaceBusiness} className="font-medium underline">
            בדיקה ואישור
          </Link>
        </p>
      ) : null}
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
