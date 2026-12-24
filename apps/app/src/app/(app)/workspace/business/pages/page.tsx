'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { SitePagesView } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { Input } from '@kodem/design-system/components/ui/input';
import { AddExternalDialog } from '../../../../../components/site-pages/add-external-dialog';
import {
  buildPageTree,
  externalPageNodes,
  filterTree,
  groupNode,
  pagesOf,
  sourceTreePages,
  type PageState,
  type TreeNode,
  type TreePage,
} from '../../../../../components/site-pages/build-page-tree';
import { CrawlDialog } from '../../../../../components/site-pages/crawl-dialog';
import { CrawlStatus } from '../../../../../components/site-pages/crawl-status';
import { PageDetails } from '../../../../../components/site-pages/page-details';
import { PageTree } from '../../../../../components/site-pages/page-tree';
import { ScheduleSettings } from '../../../../../components/site-pages/schedule-settings';
import { useSitePages } from '../../../../../components/site-pages/use-site-pages';
import { api, isApiError } from '../../../../../lib/api';
import { can } from '../../../../../lib/auth/permissions';
import { ROUTES } from '../../../../../lib/constants';
import { useAuth } from '../../../../../providers/auth-provider';

const FILTERS: { label: string; states: PageState[] | null }[] = [
  { label: 'הכול', states: null },
  { label: 'השתנו', states: ['new', 'changed'] },
  { label: 'נכשלו', states: ['failed'] },
  { label: 'לא קיימים', states: ['absent'] },
];

function toGroups({ sources, pages }: SitePagesView): TreeNode[] {
  const websites = sources
    .filter((source) => source.kind === 'website')
    .map((source) => groupNode(source.id, source.host, buildPageTree(sourceTreePages(source, pages))));
  const external = sources
    .filter((source) => source.kind === 'external_page')
    .flatMap((source) => externalPageNodes(sourceTreePages(source, pages)));
  return [...websites, groupNode('external', 'דפים חיצוניים', external)].filter((group) => group.children.length > 0);
}

function lastCrawled({ sources }: SitePagesView): string | null {
  const latest = Math.max(0, ...sources.map((source) => (source.lastCrawledAt ? Date.parse(source.lastCrawledAt) : 0)));
  return latest ? new Date(latest).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }) : null;
}

export default function SitePagesPage() {
  const { role, workspace } = useAuth();
  const { view, error, setError, load } = useSitePages();
  const [dialog, setDialog] = useState<'crawl' | 'external' | null>(null);
  const [opened, setOpened] = useState<TreePage | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState(FILTERS[0]);
  const [busy, setBusy] = useState(false);
  const canEdit = can(role, 'workspace.settings.update');

  const groups = useMemo(() => (view ? toGroups(view) : []), [view]);
  const query = search.trim().toLowerCase();
  const filtering = Boolean(query) || filter.states !== null;
  const shown = useMemo(() => {
    if (!filtering) return groups;
    return filterTree(groups, (page) => {
      if (filter.states && !(page.state && filter.states.includes(page.state))) return false;
      return !query || `${page.title ?? ''} ${page.url} ${readable(page.url)}`.toLowerCase().includes(query);
    });
  }, [groups, filtering, filter, query]);

  const counts = useMemo(() => {
    const states = pagesOf(groups).map((page) => page.state);
    const count = (state: PageState) => states.filter((other) => other === state).length;
    return [
      [count('changed'), 'השתנו'],
      [count('new'), 'חדשים'],
      [count('failed'), 'נכשלו'],
      [count('absent'), 'לא קיימים יותר'],
    ] as const;
  }, [groups]);

  async function act(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      await load();
    } catch (err) {
      await load();
      setError(isApiError(err) ? err.message : 'הפעולה נכשלה. נסו שוב.');
    } finally {
      setBusy(false);
    }
  }

  async function started() {
    setDialog(null);
    await load();
  }

  const date = view ? lastCrawled(view) : null;
  return (
    <main className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold">דפי האתר</h1>
          {date ? (
            <p className="text-sm text-muted-foreground">
              {[`נסרק לאחרונה ב-${date}`, ...counts.filter(([count]) => count > 0).map(([count, label]) => `${count} ${label}`)].join(' · ')}
            </p>
          ) : null}
          <Link href={ROUTES.workspaceBusiness} className="text-sm underline-offset-4 hover:underline">
            חזרה לפרופיל העסק
          </Link>
        </div>
        {view && canEdit ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setDialog('external')}>
              הוספת דף
            </Button>
            {groups.length ? (
              <Button type="button" onClick={() => setDialog('crawl')}>
                סריקה חוזרת
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {!view && !error ? <p className="text-sm">טוען…</p> : null}
      {view?.sources.map((source) => (
        <CrawlStatus
          key={source.id}
          source={source}
          canEdit={canEdit}
          busy={busy}
          onCancel={(crawlId) => void act(() => api.cancelSiteCrawl(crawlId))}
          onPublish={(crawlId) => void act(() => api.publishSiteCrawl(crawlId))}
          onRemove={(sourceId) => void act(() => api.deleteSiteSource(sourceId))}
        />
      ))}
      {view && groups.length === 0 ? (
        <div className="space-y-4 rounded-md border p-6">
          <p className="max-w-[65ch] text-sm leading-6">
            כאן יופיעו דפי האתר שהמערכת קראה, כדי שתוכלו לראות מה היא יודעת על העסק ולתקן.
          </p>
          {canEdit ? (
            <Button type="button" onClick={() => setDialog('crawl')}>
              סריקת האתר
            </Button>
          ) : null}
        </div>
      ) : null}
      {groups.length ? (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Input
              type="search"
              aria-label="חיפוש בכותרת או בכתובת"
              placeholder="חיפוש בכותרת או בכתובת"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="sm:max-w-xs"
            />
            <div className="flex flex-wrap gap-1" role="group" aria-label="סינון לפי מצב">
              {FILTERS.map((option) => (
                <Button
                  key={option.label}
                  type="button"
                  size="sm"
                  variant={option === filter ? 'secondary' : 'ghost'}
                  aria-pressed={option === filter}
                  onClick={() => setFilter(option)}
                >
                  {option.label}
                </Button>
              ))}
            </div>
          </div>
          {shown.length ? (
            <PageTree label="דפי האתר" nodes={shown} onOpen={setOpened} expandAll={filtering} />
          ) : (
            <p className="text-sm text-muted-foreground">אין דפים שמתאימים לחיפוש.</p>
          )}
        </>
      ) : null}
      {view && groups.length ? (
        <ScheduleSettings
          sources={view.sources}
          available={view.canMerge}
          disabled={!canEdit || busy}
          onChange={(sourceId, every) => void act(() => api.setSiteSchedule(sourceId, every))}
        />
      ) : null}
      {view && dialog === 'crawl' ? (
        <CrawlDialog
          open
          onOpenChange={(open) => (open ? undefined : setDialog(null))}
          view={view}
          websiteUrl={workspace?.websiteUrl ?? view.sources.find((source) => source.kind === 'website')?.baseUrl ?? ''}
          onStarted={() => void started()}
        />
      ) : null}
      {dialog === 'external' ? (
        <AddExternalDialog
          open
          onOpenChange={(open) => {
            if (open) return;
            setDialog(null);
            void load();
          }}
          onStarted={() => void started()}
        />
      ) : null}
      {opened ? (
        <PageDetails
          page={opened}
          canEdit={canEdit}
          onClose={() => setOpened(null)}
          onDeleted={() => {
            setOpened(null);
            void load();
          }}
        />
      ) : null}
    </main>
  );
}

function readable(url: string): string {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}
