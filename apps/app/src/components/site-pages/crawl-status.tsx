import type { SiteCrawlView, SitePageFailure, SiteSourceView } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { Progress } from '@kodem/design-system/components/ui/progress';
import Link from 'next/link';
import { ROUTES } from '../../lib/constants';
import { BlockedSiteNote } from './blocked-site-note';
import { FAILURE_LABELS, isBlocked } from './labels';

export function isCrawling(crawl: SiteCrawlView | null): boolean {
  return crawl?.status === 'pending' || crawl?.status === 'running';
}

/** The first crawl of a new customer's website, which starts by itself within a minute or two. */
export function isWaiting(source: SiteSourceView): boolean {
  return !source.crawl && source.every === 'off' && source.nextCrawlAt !== null;
}

export function isAnalyzing(crawl: SiteCrawlView | null): boolean {
  return crawl?.analysis === 'pending' || crawl?.analysis === 'running';
}

interface Props {
  source: SiteSourceView;
  canEdit: boolean;
  busy: boolean;
  onCancel: (crawlId: string) => void;
  onPublish: (crawlId: string) => void;
  onRemove: (sourceId: string) => void;
}

type PanelProps<Action extends keyof Props> = { crawl: SiteCrawlView } & Pick<Props, 'canEdit' | 'busy' | Action>;

/** What the latest crawl of a source needs the owner to know. Nothing after a clean one. */
export function CrawlStatus({ source, ...actions }: Props) {
  const { crawl, host } = source;
  if (isWaiting(source)) {
    return (
      <p className="rounded-md border p-4 text-sm" role="status">
        הסריקה הראשונה של {host} תתחיל בעוד רגע, בלי שתצטרכו לעשות דבר.
      </p>
    );
  }
  if (!crawl) return null;
  if (isCrawling(crawl)) return <CrawlProgress crawl={crawl} host={host} {...actions} />;
  if (crawl.status === 'awaiting_approval') return <ApprovalRequest crawl={crawl} host={host} {...actions} />;
  if (crawl.status === 'failed') return <FailedCrawl crawl={crawl} source={source} {...actions} />;
  return crawl.status === 'done' ? <AnalysisStatus crawl={crawl} host={host} /> : null;
}

function CrawlProgress({ crawl, host, canEdit, busy, onCancel }: PanelProps<'onCancel'> & { host: string }) {
  return (
    <section className="space-y-3 rounded-md border p-4" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">
          {crawl.processed === 0 ? `מתחילים לסרוק את ${host}` : `נסרקו ${crawl.processed} מתוך ${crawl.total} דפים ב-${host}`}
        </p>
        {canEdit ? (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onCancel(crawl.id)}>
            ביטול
          </Button>
        ) : null}
      </div>
      <Progress
        dir="ltr"
        aria-label="התקדמות הסריקה"
        className="h-2 bg-muted"
        value={crawl.total ? Math.round((crawl.processed / crawl.total) * 100) : 0}
      />
      <p className="text-sm text-muted-foreground">
        {crawl.saved} נשמרו · {crawl.failed} נכשלו. המידע הקיים נשאר פעיל עד סוף הסריקה.
      </p>
      {crawl.automatic ? (
        <p className="text-sm text-muted-foreground">הסריקה התחילה אוטומטית, לפי מספר הדפים בתוכנית שלכם.</p>
      ) : null}
    </section>
  );
}

function ApprovalRequest({
  crawl,
  host,
  canEdit,
  busy,
  onCancel,
  onPublish,
}: PanelProps<'onCancel' | 'onPublish'> & { host: string }) {
  return (
    <section className="space-y-3 rounded-md border p-4" role="status">
      <p className="text-sm font-medium">
        רק {crawl.saved} מתוך {crawl.total} דפים נסרקו בהצלחה ב-{host}
      </p>
      <p className="text-sm text-muted-foreground">
        המידע הקיים עדיין פעיל. אפשר להחליף אותו במה שנסרק, או להשאיר אותו.
      </p>
      <FailureList failures={crawl.failures} />
      {isBlocked(crawl.failures) ? <BlockedSiteNote /> : null}
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy} onClick={() => onPublish(crawl.id)}>
            הפעלה בכל זאת
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => onCancel(crawl.id)}>
            השארת המידע הקיים
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function FailedCrawl({ crawl, source, canEdit, busy, onRemove }: PanelProps<'onRemove' | 'source'>) {
  return (
    <section className="space-y-3 rounded-md border border-destructive/40 p-4" role="status">
      <p className="text-sm font-medium">
        {crawl.errorCode === 'interrupted'
          ? `הסריקה של ${source.host} נעצרה באמצע. אפשר להתחיל אותה שוב.`
          : `לא הצלחנו לקרוא אף דף ב-${source.host}`}
      </p>
      <FailureList failures={crawl.failures} />
      {isBlocked(crawl.failures) ? <BlockedSiteNote /> : null}
      {canEdit && !source.lastCrawledAt ? (
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onRemove(source.id)}>
          הסרה מהרשימה
        </Button>
      ) : null}
    </section>
  );
}

function AnalysisStatus({ crawl, host }: { crawl: SiteCrawlView; host: string }) {
  if (!crawl.analysis) return null;
  if (isAnalyzing(crawl)) {
    return (
      <p className="text-sm text-muted-foreground" aria-live="polite">
        מנתחים את התוכן של {host}
      </p>
    );
  }
  if (crawl.analysis === 'waiting_for_profile') {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        הדפים של {host} נשמרו.{' '}
        <Link href={ROUTES.setup} className="text-foreground underline underline-offset-4">
          השלימו את פרטי העסק
        </Link>{' '}
        כדי שננתח את התוכן שלהם.
      </p>
    );
  }
  if (crawl.analysis === 'failed') {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        לא הצלחנו לנתח את התוכן של {host}. הדפים עצמם נשמרו.
      </p>
    );
  }
  return (
    <p className="text-sm text-muted-foreground" role="status">
      {crawl.analysis === 'partial'
        ? `חלק מהדפים לא נותחו ב-${host}. ייתכן שמכסת ה-AI של התוכנית נוצלה. `
        : `התוכן של ${host} נותח. `}
      <Link href={ROUTES.workspaceBusiness} className="text-foreground underline underline-offset-4">
        לבדיקת המידע שמצאנו
      </Link>
    </p>
  );
}

function FailureList({ failures }: { failures: SitePageFailure[] }) {
  if (failures.length === 0) return null;
  return (
    <ul className="max-h-60 space-y-1 overflow-y-auto text-sm">
      {failures.map(({ url, reason }) => (
        <li key={url} className="flex flex-wrap justify-between gap-x-4">
          <bdi dir="ltr" className="min-w-0 break-all">
            {url}
          </bdi>
          <span className="text-muted-foreground">{FAILURE_LABELS[reason]}</span>
        </li>
      ))}
    </ul>
  );
}
