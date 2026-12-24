'use client';

import { useMemo, useRef, useState, type FormEvent } from 'react';
import type { DiscoveredPage, SiteCrawlMode, SiteDiscoveryView, SitePagesView } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@kodem/design-system/components/ui/dialog';
import { Input } from '@kodem/design-system/components/ui/input';
import { Label } from '@kodem/design-system/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@kodem/design-system/components/ui/radio-group';
import { api, isApiError } from '../../lib/api';
import { BlockedSiteNote } from './blocked-site-note';
import { buildPageTree } from './build-page-tree';
import { pageCountLabel } from './labels';
import { PageTree } from './page-tree';

/** Finds the pages of the website, and lets the owner choose what to crawl. */
export function CrawlDialog({
  open,
  onOpenChange,
  view,
  websiteUrl,
  onStarted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: SitePagesView;
  websiteUrl: string;
  onStarted: () => void;
}) {
  const [url, setUrl] = useState(websiteUrl);
  const [found, setFound] = useState<SiteDiscoveryView | null>(null);
  const [added, setAdded] = useState<DiscoveredPage[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<SiteCrawlMode>('replace');
  const [newPage, setNewPage] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  /** Kept until the server answers, so a lost answer cannot start a second crawl. */
  const idempotencyKey = useRef(crypto.randomUUID());

  const { quota, maxPagesPerCrawl } = view;
  const left = quota.limit === null ? null : Math.max(0, quota.limit - quota.used);
  const allowed = left === null ? maxPagesPerCrawl : Math.min(left, maxPagesPerCrawl);
  const hasPages = found ? view.pages.some((page) => page.sourceId === found.source.id) : false;

  const nodes = useMemo(
    () =>
      buildPageTree(
        [...(found?.pages ?? []), ...added].map((page) => ({
          key: page.url,
          url: page.url,
          title: page.title ?? null,
          note: page.deleted ? 'נמחק בעבר' : undefined,
        })),
      ),
    [found, added],
  );

  /** One request at a time, whatever is clicked. */
  async function run(work: () => Promise<void>, fallback: string) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(isApiError(err) ? err.message : fallback);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  function discover(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      setFound(null);
      const result = await api.discoverSitePages(url);
      // Replacing turns off every page that is not selected, so the earlier choice stays.
      const chosen = view.pages.filter((page) => page.sourceId === result.source.id && page.status === 'active');
      const known = new Set(result.pages.map((page) => page.url));
      const selection = new Set(chosen.map((page) => page.url));
      for (const page of result.pages) {
        if (page.suggested && selection.size < allowed) selection.add(page.url);
      }
      setFound(result);
      setAdded(
        chosen
          .filter((page) => !known.has(page.url))
          .map(({ url: address, title }) => ({ url: address, title: title ?? undefined, suggested: false, deleted: false })),
      );
      setSelected(selection);
    }, 'חיפוש הדפים נכשל. נסו שוב.');
  }

  function addPage(event: FormEvent) {
    event.preventDefault();
    if (!found) return;
    const address = sameSiteUrl(newPage, found.source.baseUrl);
    if (!address) {
      setAddError(`אפשר להוסיף כאן רק דפים מ-${found.source.host}`);
      return;
    }
    setAddError(null);
    setNewPage('');
    if (![...found.pages, ...added].some((page) => page.url === address)) {
      setAdded([...added, { url: address, suggested: false, deleted: false }]);
    }
    setSelected(new Set(selected).add(address));
  }

  function start() {
    if (!found) return;
    void run(async () => {
      try {
        await api.startSiteCrawl({
          sourceId: found.source.id,
          urls: [...selected],
          mode,
          idempotencyKey: idempotencyKey.current,
        });
      } catch (err) {
        if (isApiError(err) && err.status < 500) idempotencyKey.current = crypto.randomUUID();
        throw err;
      }
      idempotencyKey.current = crypto.randomUUID();
      onStarted();
    }, 'הסריקה לא התחילה. נסו שוב.');
  }

  const overLimit =
    left !== null && selected.size > left
      ? `${left === 0 ? 'לא נשארו לכם דפים' : left === 1 ? 'נשאר לכם דף אחד' : `נשארו לכם ${left} דפים`} לסריקה החודש. בטלו חלק מהבחירה.`
      : selected.size > maxPagesPerCrawl
        ? `אפשר לסרוק עד ${pageCountLabel(maxPagesPerCrawl)} בכל סריקה בתוכנית שלכם. בטלו חלק מהבחירה.`
        : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col overflow-y-auto sm:max-w-2xl [&>button:last-child]:left-4 [&>button:last-child]:right-auto">
        <DialogHeader className="text-start sm:text-start">
          <DialogTitle>סריקת האתר</DialogTitle>
          <DialogDescription>מחפשים את דפי האתר, ואתם בוחרים מה המערכת תקרא.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={discover}>
          <div className="flex-1 space-y-2">
            <Label htmlFor="site-crawl-url">כתובת האתר</Label>
            <Input id="site-crawl-url" dir="ltr" value={url} disabled={busy} onChange={(event) => setUrl(event.target.value)} />
          </div>
          <Button type="submit" variant={found ? 'outline' : 'default'} disabled={busy || !url.trim()}>
            גילוי דפים
          </Button>
        </form>
        {busy && !found ? (
          <p className="text-sm text-muted-foreground" aria-live="polite">
            מחפשים דפים באתר. זה יכול לקחת עד חצי דקה.
          </p>
        ) : null}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {found ? (
          <>
            {found.pages.length === 0 ? (
              <BlockedSiteNote />
            ) : !found.complete ? (
              <p className="text-sm text-muted-foreground">ייתכן שלא מצאנו את כל הדפים. אפשר להוסיף דף חסר למטה.</p>
            ) : null}
            {nodes.length ? (
              <div className="max-h-[40dvh] min-h-24 overflow-y-auto rounded-md border p-2">
                <PageTree label="הדפים שנמצאו באתר" nodes={nodes} selection={{ selected, onChange: setSelected }} />
              </div>
            ) : null}
            <p className="text-sm font-medium" aria-live="polite">
              {left === null ? `נבחרו ${selected.size}` : `נבחרו ${selected.size} · נשארו ${left} החודש`}
            </p>
            {overLimit ? <p className="text-sm text-destructive">{overLimit}</p> : null}
            <form className="space-y-2" onSubmit={addPage}>
              <Label htmlFor="site-crawl-add">הוספת דף מהאתר</Label>
              <div className="flex gap-2">
                <Input
                  id="site-crawl-add"
                  dir="ltr"
                  value={newPage}
                  aria-describedby={addError ? 'site-crawl-add-error' : undefined}
                  onChange={(event) => setNewPage(event.target.value)}
                />
                <Button type="submit" variant="outline" disabled={!newPage.trim()}>
                  הוספה
                </Button>
              </div>
              {addError ? (
                <p id="site-crawl-add-error" className="text-sm text-destructive">
                  {addError}
                </p>
              ) : null}
            </form>
            {hasPages ? (
              <RadioGroup
                dir="rtl"
                aria-label="מה לעשות עם המידע הקיים"
                value={mode}
                onValueChange={(value) => setMode(value === 'merge' ? 'merge' : 'replace')}
              >
                <ModeOption
                  value="replace"
                  title="החלפת המידע הקיים"
                  description="דפים שלא בחרתם יפסיקו להיות פעילים"
                />
                <ModeOption
                  value="merge"
                  title="הוספה למידע הקיים"
                  description={view.canMerge ? 'הדפים הקיימים יישארו פעילים' : 'זמין בתוכניות בתשלום'}
                  disabled={!view.canMerge}
                />
              </RadioGroup>
            ) : null}
            <DialogFooter>
              <Button type="button" disabled={busy || selected.size === 0 || Boolean(overLimit)} onClick={start}>
                סריקה
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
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
