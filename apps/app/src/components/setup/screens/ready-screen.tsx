'use client';

import { useEffect, useState } from 'react';
import { Check, Circle } from 'lucide-react';
import { api } from '../../../lib/api';
import { Skeleton } from '@kodem/design-system/components/ui/skeleton';
import {
  SetupHeadline,
  SetupNavButtons,
  SetupShell,
} from '../setup-shell';
import type { SetupScreenProps } from '../setup-journey';
import { AgentActivation } from '../../agent/agent-activation';

const CHANNEL_LABELS: Record<string, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  facebook: 'Facebook',
  telegram: 'Telegram',
  google_business: 'Google Business',
};

type ReadyItem = { label: string; done: boolean; hint?: string };

function ReadyCalculatingSkeleton() {
  return (
    <div className="space-y-6 text-start" aria-busy aria-live="polite">
      <div className="space-y-2">
        <Skeleton className="h-9 w-56 max-w-full" />
        <Skeleton className="h-5 w-72 max-w-full" />
      </div>

      <ul className="space-y-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <li key={i} className="flex items-center gap-3">
            <Skeleton className="size-4 shrink-0 rounded-full" />
            <Skeleton className="h-4 w-40 max-w-[70%]" />
          </li>
        ))}
      </ul>

      <div className="space-y-3">
        <Skeleton className="h-4 w-28" />
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="size-4 shrink-0 rounded-full" />
            <Skeleton className="h-4 w-32 max-w-[60%]" />
          </div>
        ))}
      </div>

      <Skeleton className="h-11 w-32 rounded-xl" />
    </div>
  );
}

export function ReadyScreen({
  state,
  isSubmitting,
  error,
  onComplete,
  goBack,
  onRefresh,
}: SetupScreenProps & { onComplete: () => void }) {
  const [calculating, setCalculating] = useState(true);
  const [coverage, setCoverage] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        await onRefresh?.();
        const record = await api.getBusinessRecord().catch(() => null);
        if (!cancelled && record) setCoverage(Math.round(record.knowledgeCoverage * 100));
      } finally {
        // Brief settle so skeleton is visible while final prefs land.
        await new Promise((resolve) => setTimeout(resolve, 600));
        if (!cancelled) setCalculating(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [onRefresh]);

  const showSkeleton = calculating || isSubmitting;
  const connected = (state.setup.connections?.connected ?? []).map((id) => CHANNEL_LABELS[id] ?? id);
  const messaging = connected.filter((name) => name !== 'Google Business');
  const items: ReadyItem[] = [
    { label: 'פרופיל העסק אושר', done: Boolean(state.setup.confirmedProfile) },
    coverage === null
      ? { label: 'הידע של הסוכן נשמר', done: Boolean(state.setup.confirmedProfile) }
      : {
          label: `הסוכן יודע לענות על ${coverage}% מהשאלות הנפוצות`,
          done: coverage >= 50,
          hint: coverage < 50 ? 'אפשר להשלים בכל רגע מפרופיל העסק' : undefined,
        },
    messaging.length
      ? { label: `הסוכן מחובר ל-${messaging.join(', ')}`, done: true }
      : { label: 'עוד לא חובר ערוץ שיחה', done: false, hint: 'אפשר לחבר WhatsApp מהדשבורד' },
    { label: 'ה-CRM מוכן לקבל לידים', done: true },
  ];

  if (showSkeleton) {
    return (
      <SetupShell>
        <SetupHeadline
          title="מתחילים לעבוד"
          subtitle={
            isSubmitting
              ? 'מכינים את הכניסה לסביבת העבודה…'
              : 'מחשבים את ההגדרות האחרונות…'
          }
        />
        <ReadyCalculatingSkeleton />
        {error ? <p className="mt-4 text-sm text-destructive">{error}</p> : null}
      </SetupShell>
    );
  }

  return (
    <SetupShell>
      <SetupHeadline
        title="הסוכן הראשון שלכם"
        subtitle="כתבו לו כמו לקוח. הוא יתחיל לענות ללקוחות רק אחרי שתפעילו אותו."
      />

      <div className="mb-8 space-y-6 text-start">
        <AgentActivation
          businessName={state.setup.confirmedProfile?.businessName}
          hasChannel={messaging.length > 0}
          inSetup
        />
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.label} className="flex items-start gap-3 text-sm">
              {item.done ? (
                <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              ) : (
                <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              )}
              <span>
                {item.label}
                {item.hint ? (
                  <span className="block text-xs text-muted-foreground">{item.hint}</span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}

      <SetupNavButtons
        continueDisabled={isSubmitting}
        continueLabel={isSubmitting ? 'נכנסים…' : 'כניסה לסביבת העבודה'}
        onContinue={onComplete}
        onBack={() => void goBack('ready')}
        backDisabled={isSubmitting}
      />
    </SetupShell>
  );
}
