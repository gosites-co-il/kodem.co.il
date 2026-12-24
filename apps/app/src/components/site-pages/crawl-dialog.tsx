'use client';

import { useRef, useState, type FormEvent } from 'react';
import type { SiteCrawlMode, SiteDiscoveryView, SitePagesView } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@kodem/design-system/components/ui/dialog';
import { Input } from '@kodem/design-system/components/ui/input';
import { Label } from '@kodem/design-system/components/ui/label';
import { api, isApiError } from '../../lib/api';
import { FoundPages } from './found-pages';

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
  const [mode, setMode] = useState<SiteCrawlMode>('replace');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  /** Kept until the server answers, so a lost answer cannot start a second crawl. */
  const idempotencyKey = useRef<string | null>(null);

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
      setFound(await api.discoverSitePages(url));
    }, 'חיפוש הדפים נכשל. נסו שוב.');
  }

  function start({ source }: SiteDiscoveryView, urls: string[]) {
    void run(async () => {
      idempotencyKey.current ??= crypto.randomUUID();
      try {
        await api.startSiteCrawl({
          sourceId: source.id,
          urls,
          mode,
          idempotencyKey: idempotencyKey.current,
        });
      } catch (err) {
        if (isApiError(err) && err.status < 500) idempotencyKey.current = null;
        throw err;
      }
      idempotencyKey.current = null;
      onStarted();
    }, 'הסריקה לא התחילה. נסו שוב.');
  }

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
          <FoundPages found={found} view={view} mode={mode} onModeChange={setMode} busy={busy} onStart={(urls) => start(found, urls)} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
