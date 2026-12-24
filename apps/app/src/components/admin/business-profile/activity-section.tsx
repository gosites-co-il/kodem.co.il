'use client';

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { ADMIN_PROFILE_DAYS, type AdminBusinessStats } from '@kodem/contracts';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@kodem/design-system/components/ui/chart';
import { formatDateTime, formatDayMonth, formatNumber } from '../format';
import { Empty, Section } from './section';

const chartConfig = {
  count: { label: 'הודעות מלקוחות', theme: { light: '#00897b', dark: '#12a59e' } },
} satisfies ChartConfig;

export function ActivitySection({ stats }: { stats: AdminBusinessStats }) {
  const inbound = stats.dailyInbound.reduce((sum, day) => sum + day.count, 0);
  const agentShare = stats.outboundRecent
    ? Math.round((stats.agentRepliesRecent / stats.outboundRecent) * 100)
    : null;
  const recent = `ב-${ADMIN_PROFILE_DAYS} הימים האחרונים`;

  return (
    <Section title="שימוש ופעילות">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
        <Stat label="אנשי קשר" value={stats.contacts} />
        <Stat label="לידים" value={stats.leads} note={`${formatNumber(stats.leadsRecent)} חדשים`} />
        <Stat
          label="שיחות"
          value={stats.conversations}
          note={`${formatNumber(stats.conversationsRecent)} חדשות`}
        />
        <Stat
          label="תשובות הסוכן"
          value={stats.agentRepliesRecent}
          note={agentShare === null ? 'לא נשלחו הודעות' : `${agentShare}% מההודעות שנשלחו`}
        />
      </dl>
      <p className="text-xs text-muted-foreground">
        חדשים, חדשות ותשובות הסוכן: {recent}.{' '}
        {stats.lastMessageAt ? `ההודעה האחרונה: ${formatDateTime(stats.lastMessageAt)}.` : null}
      </p>

      <div className="space-y-2">
        <h4 className="text-sm font-medium">
          הודעות מלקוחות {recent}: {formatNumber(inbound)}
        </h4>
        {inbound === 0 ? (
          <Empty>לא התקבלו הודעות בתקופה הזו.</Empty>
        ) : (
          <>
            <ChartContainer config={chartConfig} dir="ltr" className="aspect-auto h-44 w-full">
              <BarChart data={stats.dailyInbound} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  minTickGap={28}
                  tickFormatter={formatDayMonth}
                />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      dir="rtl"
                      labelFormatter={(label) => formatDayMonth(String(label))}
                    />
                  }
                />
                <Bar dataKey="count" fill="var(--color-count)" radius={[4, 4, 0, 0]} maxBarSize={24} />
              </BarChart>
            </ChartContainer>
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">הצגה כטבלה</summary>
              <table className="mt-2">
                <thead>
                  <tr>
                    <th className="pe-8 text-start font-medium">יום</th>
                    <th className="text-start font-medium">הודעות</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.dailyInbound
                    .filter((day) => day.count > 0)
                    .map((day) => (
                      <tr key={day.date}>
                        <td className="pe-8">{formatDayMonth(day.date)}</td>
                        <td>{formatNumber(day.count)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </details>
          </>
        )}
      </div>
    </Section>
  );
}

function Stat({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold">{formatNumber(value)}</dd>
      {note ? <dd className="text-xs text-muted-foreground">{note}</dd> : null}
    </div>
  );
}
