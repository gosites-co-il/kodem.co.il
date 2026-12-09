'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { AgentActivity } from '@kodem/contracts';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@kodem/design-system/components/ui/card';
import { ROUTES } from '../../lib/constants';
import { api } from '../../lib/api';

const STATS: { key: keyof Omit<AgentActivity, 'days'>; label: string }[] = [
  { key: 'conversations', label: 'לקוחות שקיבלו מענה' },
  { key: 'replies', label: 'תשובות' },
  { key: 'leads', label: 'לידים חדשים' },
  { key: 'handoffs', label: 'הועברו אליכם' },
];

/** What the AI agent did this week. Hidden until the agent is on or has worked. */
export function AgentActivityCard() {
  const [data, setData] = useState<{ enabled: boolean; activity: AgentActivity } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getAgentActivity()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!data || (!data.enabled && data.activity.replies === 0)) return null;
  const { activity } = data;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="text-base">הסוכן ב-{activity.days} הימים האחרונים</CardTitle>
          <CardDescription>
            {activity.replies === 0
              ? 'הסוכן פעיל ומחכה להודעה הראשונה מלקוח.'
              : 'שיחות שהסוכן ענה עליהן בערוצים המחוברים.'}
          </CardDescription>
        </div>
        <Link
          href={ROUTES.workspaceSettingsAgent}
          className="shrink-0 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          הגדרות
        </Link>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {STATS.map((stat) => (
            <div key={stat.key} className="rounded-lg border bg-muted/30 p-3">
              <dt className="text-xs text-muted-foreground">{stat.label}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">{activity[stat.key]}</dd>
            </div>
          ))}
        </dl>
        {activity.handoffs > 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            שיחות שהועברו אליכם מחכות{' '}
            <Link href="/conversations" className="font-medium text-foreground underline underline-offset-4">
              באינבוקס
            </Link>
            . כל פרט שתוסיפו לידע על העסק יעזור לסוכן לענות בעצמו בפעם הבאה.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
