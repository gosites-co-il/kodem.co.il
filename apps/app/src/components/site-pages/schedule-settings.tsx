import type { SiteCrawlEvery, SiteSourceView } from '@kodem/contracts';

const OPTIONS: Record<SiteCrawlEvery, string> = { off: 'כבוי', weekly: 'פעם בשבוע', monthly: 'פעם בחודש' };

/** How often each crawled source is read again by itself. */
export function ScheduleSettings({
  sources,
  available,
  disabled,
  onChange,
}: {
  sources: SiteSourceView[];
  /** Paid plans only. */
  available: boolean;
  disabled: boolean;
  onChange: (sourceId: string, every: SiteCrawlEvery) => void;
}) {
  const crawled = sources.filter((source) => source.lastCrawledAt);
  if (crawled.length === 0) return null;
  return (
    <section className="space-y-3 border-t pt-6">
      <div className="space-y-1">
        <h2 className="font-semibold">סריקה אוטומטית</h2>
        <p className="text-sm text-muted-foreground">
          {available ? 'קוראים שוב את הדפים ומוסיפים דפים עסקיים חדשים.' : 'זמין בתוכניות בתשלום'}
        </p>
      </div>
      {crawled.map((source) => {
        const id = `site-schedule-${source.id}`;
        return (
          <div key={source.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <label htmlFor={id} dir="ltr" className="min-w-0 break-all">
              {source.kind === 'website' ? source.host : source.baseUrl.replace(/^https:\/\//, '')}
            </label>
            <select
              id={id}
              value={source.every}
              disabled={disabled || !available}
              onChange={(event) => onChange(source.id, event.target.value as SiteCrawlEvery)}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              {Object.entries(OPTIONS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            {available && source.every !== 'off' && source.nextCrawlAt ? (
              <span className="text-muted-foreground">
                הסריקה הבאה: {new Date(source.nextCrawlAt).toLocaleDateString('he-IL', { day: 'numeric', month: 'long' })}
              </span>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
