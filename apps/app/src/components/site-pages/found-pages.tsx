import { useMemo, useState, type FormEvent } from 'react';
import type { DiscoveredPage, SiteCrawlMode, SiteDiscoveryView, SitePagesView } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { DialogFooter } from '@kodem/design-system/components/ui/dialog';
import { Input } from '@kodem/design-system/components/ui/input';
import { Label } from '@kodem/design-system/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@kodem/design-system/components/ui/radio-group';
import { BlockedSiteNote } from './blocked-site-note';
import { buildPageTree } from './build-page-tree';
import { pageCountLabel } from './labels';
import { PageTree } from './page-tree';

/** The choice of what to crawl among the pages of one discovery. */
export function FoundPages({
  found,
  view,
  mode,
  onModeChange,
  busy,
  onStart,
}: {
  found: SiteDiscoveryView;
  view: SitePagesView;
  mode: SiteCrawlMode;
  onModeChange: (mode: SiteCrawlMode) => void;
  busy: boolean;
  onStart: (urls: string[]) => void;
}) {
  const [initial] = useState(() => initialChoice(found, view));
  const [added, setAdded] = useState(initial.added);
  const [selected, setSelected] = useState(initial.selected);

  const left = pagesLeft(view);
  const overLimit = overLimitText(selected.size, left, view.maxPagesPerCrawl);
  const hasPages = view.pages.some((page) => page.sourceId === found.source.id);
  const nodes = useMemo(
    () =>
      buildPageTree(
        [...found.pages, ...added].map((page) => ({
          key: page.url,
          url: page.url,
          title: page.title ?? null,
          note: page.deleted ? 'נמחק בעבר' : undefined,
        })),
      ),
    [found, added],
  );

  function addPage(url: string) {
    if (![...found.pages, ...added].some((page) => page.url === url)) {
      setAdded([...added, { url, priority: 1, deleted: false }]);
    }
    setSelected(new Set(selected).add(url));
  }

  return (
    <>
      <DiscoveryNote found={found} />
      {nodes.length ? (
        <div className="max-h-[40dvh] min-h-24 overflow-y-auto rounded-md border p-2">
          <PageTree label="הדפים שנמצאו באתר" nodes={nodes} selection={{ selected, onChange: setSelected }} />
        </div>
      ) : null}
      <p className="text-sm font-medium" aria-live="polite">
        {left === null ? `נבחרו ${selected.size}` : `נבחרו ${selected.size} · נשארו ${left} החודש`}
      </p>
      {overLimit ? <p className="text-sm text-destructive">{overLimit}</p> : null}
      <AddPageForm source={found.source} onAdd={addPage} />
      {hasPages ? <ModeChoice mode={mode} onChange={onModeChange} canMerge={view.canMerge} /> : null}
      <DialogFooter>
        <Button type="button" disabled={busy || selected.size === 0 || Boolean(overLimit)} onClick={() => onStart([...selected])}>
          סריקה
        </Button>
      </DialogFooter>
    </>
  );
}

function DiscoveryNote({ found }: { found: SiteDiscoveryView }) {
  if (found.pages.length === 0) return <BlockedSiteNote />;
  if (found.complete) return null;
  return <p className="text-sm text-muted-foreground">ייתכן שלא מצאנו את כל הדפים. אפשר להוסיף דף חסר למטה.</p>;
}

function AddPageForm({ source, onAdd }: { source: SiteDiscoveryView['source']; onAdd: (url: string) => void }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    const url = sameSiteUrl(value, source.baseUrl);
    if (!url) {
      setError(`אפשר להוסיף כאן רק דפים מ-${source.host}`);
      return;
    }
    setError(null);
    setValue('');
    onAdd(url);
  }

  return (
    <form className="space-y-2" onSubmit={submit}>
      <Label htmlFor="site-crawl-add">הוספת דף מהאתר</Label>
      <div className="flex gap-2">
        <Input
          id="site-crawl-add"
          dir="ltr"
          value={value}
          aria-describedby={error ? 'site-crawl-add-error' : undefined}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button type="submit" variant="outline" disabled={!value.trim()}>
          הוספה
        </Button>
      </div>
      {error ? (
        <p id="site-crawl-add-error" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function ModeChoice({
  mode,
  onChange,
  canMerge,
}: {
  mode: SiteCrawlMode;
  onChange: (mode: SiteCrawlMode) => void;
  canMerge: boolean;
}) {
  return (
    <RadioGroup
      dir="rtl"
      aria-label="מה לעשות עם המידע הקיים"
      value={mode}
      onValueChange={(value) => onChange(value === 'merge' ? 'merge' : 'replace')}
    >
      <ModeOption value="replace" title="החלפת המידע הקיים" description="דפים שלא בחרתם יפסיקו להיות פעילים" />
      <ModeOption
        value="merge"
        title="הוספה למידע הקיים"
        description={canMerge ? 'הדפים הקיימים יישארו פעילים' : 'זמין בתוכניות בתשלום'}
        disabled={!canMerge}
      />
    </RadioGroup>
  );
}

function ModeOption({
  value,
  title,
  description,
  disabled,
}: {
  value: SiteCrawlMode;
  title: string;
  description: string;
  disabled?: boolean;
}) {
  const id = `site-crawl-mode-${value}`;
  return (
    <div className="flex items-start gap-2">
      <RadioGroupItem id={id} value={value} disabled={disabled} aria-describedby={`${id}-description`} className="mt-0.5" />
      <div>
        <Label htmlFor={id}>{title}</Label>
        <p id={`${id}-description`} className="text-sm text-muted-foreground">
          {description}
        </p>
      </div>
    </div>
  );
}

/** Null when the plan has no monthly limit. */
function pagesLeft({ quota }: SitePagesView): number | null {
  return quota.limit === null ? null : Math.max(0, quota.limit - quota.used);
}

/** Everything the plan allows. Replacing turns off every page that is not selected, so the earlier choice comes first. */
function initialChoice(found: SiteDiscoveryView, view: SitePagesView): { added: DiscoveredPage[]; selected: Set<string> } {
  const allowed = Math.min(pagesLeft(view) ?? Infinity, view.maxPagesPerCrawl);
  const chosen = view.pages.filter((page) => page.sourceId === found.source.id && page.status === 'active');
  const known = new Set(found.pages.map((page) => page.url));
  const selected = new Set(chosen.map((page) => page.url));
  const byPriority = found.pages.filter((page) => !page.deleted).sort((a, b) => a.priority - b.priority);
  for (const page of byPriority) {
    if (selected.size >= allowed) break;
    selected.add(page.url);
  }
  const added = chosen
    .filter((page) => !known.has(page.url))
    .map(({ url, title }) => ({ url, title: title ?? undefined, priority: 1 as const, deleted: false }));
  return { added, selected };
}

function overLimitText(count: number, left: number | null, maxPages: number): string | null {
  if (left !== null && count > left) {
    const rest = left === 0 ? 'לא נשארו לכם דפים' : left === 1 ? 'נשאר לכם דף אחד' : `נשארו לכם ${left} דפים`;
    return `${rest} לסריקה החודש. בטלו חלק מהבחירה.`;
  }
  if (count <= maxPages) return null;
  return `אפשר לסרוק עד ${pageCountLabel(maxPages)} בכל סריקה בתוכנית שלכם. בטלו חלק מהבחירה.`;
}

/** The server decides again; this only answers at once. */
function sameSiteUrl(raw: string, baseUrl: string): string | null {
  const value = raw.trim();
  const bare = (host: string) => host.replace(/^www\./, '');
  try {
    const base = new URL(baseUrl);
    const looksLikeHost = bare(value).startsWith(bare(base.hostname));
    const url = new URL(looksLikeHost ? `https://${value}` : value, base);
    if (!/^https?:$/.test(url.protocol) || bare(url.hostname) !== bare(base.hostname)) return null;
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}
