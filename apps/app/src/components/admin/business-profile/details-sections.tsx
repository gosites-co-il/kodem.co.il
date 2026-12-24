'use client';

import Link from 'next/link';
import {
  planDisplayName,
  type AdminBusinessProfile,
  type PlanId,
  type UsageMetric,
} from '@kodem/contracts';
import { Status } from '@kodem/design-system/components/ui/status';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@kodem/design-system/components/ui/table';
import { ROUTES } from '../../../lib/constants';
import { CONVERSATION_CHANNEL_LABELS } from '../../../lib/conversations';
import { formatAgorot, formatDate, formatDateTime, formatNumber } from '../format';
import {
  AUDIT_LABELS,
  CONNECTION_STATUS,
  INTEGRATION_LABELS,
  MODULE_LABELS,
  PLAN_OPTIONS,
  SUBSCRIPTION_STATUS,
  WORKSPACE_STATUS,
} from '../labels';
import { Empty, Facts, Section } from './section';

type Props = { profile: AdminBusinessProfile };

const METRIC_LABELS: Record<UsageMetric, string> = {
  ai_requests: 'בקשות AI בתקופה',
  members: 'חברי צוות',
  events: 'אירועים',
  workspaces: 'סביבות',
  site_pages: 'דפי אתר שנסרקו בתקופה',
};

export function BusinessSection({ profile }: Props) {
  const { business, workspace } = profile;
  return (
    <Section title="פרטי העסק">
      <Facts
        rows={[
          ['שם משפטי', business?.legalName],
          ['תחום', business?.industry ?? workspace.industry],
          ['גודל העסק', workspace.businessSize],
          ['אתר', <WebLink key="site" url={business?.website ?? workspace.websiteUrl} />],
          ['טלפון', <Lines key="phones" values={business?.phones} ltr />],
          ['אימייל', <Lines key="emails" values={business?.emails} ltr />],
          ['כתובת', <Lines key="addresses" values={business?.addresses} />],
          ['שירותים', business?.services.join(', ')],
          ['רשתות', <Links key="social" urls={business?.socialProfiles} />],
          ['תיאור', business?.description],
          [
            'אישור הפרופיל',
            business?.approvedAt ? `אושר ב-${formatDate(business.approvedAt)}` : 'טרם אושר על ידי הלקוח',
          ],
        ]}
      />
    </Section>
  );
}

export function CustomerSection({ profile }: Props) {
  const { customer } = profile;
  return (
    <Section title="הלקוח">
      <Facts
        rows={[
          ['שם', customer.name],
          [
            'אימייל',
            <a key="email" href={`mailto:${customer.email}`} className="underline underline-offset-4">
              <bdi>{customer.email}</bdi>
            </a>,
          ],
          ['אימות אימייל', customer.emailVerified ? 'אומת' : 'לא אומת'],
          ['לקוח מאז', formatDate(customer.createdAt)],
          ['נראה לאחרונה', customer.lastSeenAt ? formatDateTime(customer.lastSeenAt) : 'לא ידוע'],
        ]}
      />
    </Section>
  );
}

export function SubscriptionSection({
  profile,
  busy,
  onPlanChange,
}: Props & { busy: boolean; onPlanChange: (planId: PlanId) => void }) {
  const { subscription, planId } = profile;
  const known = PLAN_OPTIONS.some((option) => option.value === planId);
  return (
    <Section title="חבילה" action={<Status {...SUBSCRIPTION_STATUS[subscription.status]} />}>
      <Facts
        rows={[
          [
            'תוכנית',
            <select
              key="plan"
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={planId}
              disabled={busy}
              aria-label="תוכנית"
              onChange={(event) => onPlanChange(event.target.value)}
            >
              {known ? null : <option value={planId}>{planDisplayName(planId)}</option>}
              {PLAN_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>,
          ],
          [
            'מחיר מחירון',
            subscription.priceMonthly === 0
              ? 'ללא תשלום'
              : `${formatAgorot(subscription.priceMonthly)} לחודש, ${subscription.vatIncluded ? 'כולל מע״מ' : 'לפני מע״מ'}`,
          ],
          ['מנוי מאז', subscription.since ? formatDate(subscription.since) : null],
          [
            'תקופת שימוש',
            `${formatDate(subscription.periodStart)} עד ${formatDate(subscription.periodEnd)}`,
          ],
          ['מודולים', subscription.modules.map((id) => MODULE_LABELS[id] ?? id).join(', ')],
        ]}
      />
      <div className="space-y-3">
        {subscription.usage.map((item) => (
          <UsageMeter key={item.metric} label={METRIC_LABELS[item.metric]} {...item} />
        ))}
      </div>
    </Section>
  );
}

function UsageMeter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const full = limit !== null && used >= limit;
  return (
    <div className="space-y-1.5 text-sm">
      <div className="flex justify-between gap-3">
        <span className="text-muted-foreground">{label}</span>
        <span>
          {limit === null
            ? `${formatNumber(used)}, ללא מגבלה`
            : `${formatNumber(used)} מתוך ${formatNumber(limit)}`}
          {full ? ' (המכסה מלאה)' : ''}
        </span>
      </div>
      {limit === null ? null : (
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div
            className={full ? 'h-full bg-destructive' : 'h-full bg-[#00897b] dark:bg-[#12a59e]'}
            style={{ width: `${limit === 0 ? 100 : Math.min(100, (used / limit) * 100)}%` }}
          />
        </div>
      )}
    </div>
  );
}

export function SetupSection({ profile }: Props) {
  const { agent, channels, connections } = profile;
  return (
    <Section
      title="סוכן, ערוצים וחיבורים"
      action={
        <Status
          status={agent.enabled ? 'online' : 'offline'}
          label={agent.enabled ? 'הסוכן פעיל' : 'הסוכן כבוי'}
        />
      }
    >
      {agent.triedAt ? null : <Empty>הלקוח עוד לא ניסה את הסוכן.</Empty>}
      <StatusList
        title="ערוצים"
        empty="אין ערוצים."
        items={channels.map((channel) => ({
          key: channel.type,
          name: CONVERSATION_CHANNEL_LABELS[channel.type] ?? channel.type,
          status: channel.status,
        }))}
      />
      <StatusList
        title="חיבורים"
        empty="אין חיבורים."
        items={connections.map((connection) => ({
          key: connection.id,
          name: INTEGRATION_LABELS[connection.integrationId] ?? connection.integrationId,
          note: connection.accountName,
          status: connection.status,
        }))}
      />
    </Section>
  );
}

function StatusList({
  title,
  empty,
  items,
}: {
  title: string;
  empty: string;
  items: { key: string; name: string; note?: string | null; status: keyof typeof CONNECTION_STATUS }[];
}) {
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-medium">{title}</h4>
      {items.length === 0 ? (
        <Empty>{empty}</Empty>
      ) : (
        <ul className="space-y-2 text-sm">
          {items.map((item) => (
            <li key={item.key} className="flex items-start justify-between gap-3">
              <span className="min-w-0 break-words">
                {item.name}
                {item.note ? (
                  <span className="block text-xs text-muted-foreground">
                    <bdi>{item.note}</bdi>
                  </span>
                ) : null}
              </span>
              <Status className="shrink-0" {...CONNECTION_STATUS[item.status]} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function OwnedWorkspacesSection({ profile }: Props) {
  const { ownedWorkspaces, workspace } = profile;
  return (
    <Section title={`הסביבות של הלקוח (${ownedWorkspaces.length})`}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="text-start">שם</TableHead>
            <TableHead className="text-start">סטטוס</TableHead>
            <TableHead className="text-start">תוכנית</TableHead>
            <TableHead className="text-start">חברים</TableHead>
            <TableHead className="text-start">שיחות</TableHead>
            <TableHead className="text-start">לידים</TableHead>
            <TableHead className="text-start">נוצרה</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {ownedWorkspaces.map((item) => (
            <TableRow key={item.id}>
              <TableCell className="font-medium">
                {item.id === workspace.id ? (
                  <>
                    {item.name} <span className="font-normal text-muted-foreground">(הנוכחית)</span>
                  </>
                ) : (
                  <Link
                    href={`${ROUTES.adminWorkspaces}/${item.id}`}
                    className="underline underline-offset-4"
                  >
                    {item.name}
                  </Link>
                )}
              </TableCell>
              <TableCell>
                <Status {...WORKSPACE_STATUS[item.status]} />
              </TableCell>
              <TableCell>{planDisplayName(item.planId)}</TableCell>
              <TableCell>{formatNumber(item.memberCount)}</TableCell>
              <TableCell>{formatNumber(item.conversationCount)}</TableCell>
              <TableCell>{formatNumber(item.leadCount)}</TableCell>
              <TableCell className="whitespace-nowrap">{formatDate(item.createdAt)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}

export function AuditSection({ profile }: Props) {
  return (
    <Section title="פעולות אחרונות">
      {profile.activity.length === 0 ? (
        <Empty>אין פעולות רשומות.</Empty>
      ) : (
        <ul className="space-y-3 text-sm">
          {profile.activity.map((item) => (
            <li key={item.id}>
              {AUDIT_LABELS[item.action] ?? item.action}
              <span className="block text-xs text-muted-foreground">
                {[item.actorName, formatDateTime(item.createdAt)].filter(Boolean).join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Lines({ values, ltr }: { values?: string[]; ltr?: boolean }) {
  if (!values?.length) return 'לא ידוע';
  return values.map((value) => (
    <span key={value} className="block">
      {ltr ? <bdi dir="ltr">{value}</bdi> : value}
    </span>
  ));
}

/** Customer-entered address: linked only when it is a real web address. */
function webUrl(value: string): string | null {
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

function WebLink({ url }: { url?: string | null }) {
  if (!url) return 'לא ידוע';
  const href = webUrl(url);
  const text = <bdi dir="ltr">{url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</bdi>;
  if (!href) return text;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
      {text}
    </a>
  );
}

function Links({ urls }: { urls?: string[] }) {
  if (!urls?.length) return 'לא ידוע';
  return urls.map((url) => (
    <span key={url} className="block">
      <WebLink url={url} />
    </span>
  ));
}
