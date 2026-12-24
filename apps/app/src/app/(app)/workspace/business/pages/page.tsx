'use client';

import { useMemo, useState } from 'react';
import type { SitePagesView } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import {
  buildPageTree,
  externalPageNodes,
  groupNode,
  sourceTreePages,
  type TreeNode,
  type TreePage,
} from '../../../../../components/site-pages/build-page-tree';
import { CrawlStatus } from '../../../../../components/site-pages/crawl-status';
import { PagesBrowser } from '../../../../../components/site-pages/pages-browser';
import { PagesDialogs, type PagesDialog } from '../../../../../components/site-pages/pages-dialogs';
import { PagesHeader } from '../../../../../components/site-pages/pages-header';
import { ScheduleSettings } from '../../../../../components/site-pages/schedule-settings';
import { useSitePages } from '../../../../../components/site-pages/use-site-pages';
import { api, isApiError } from '../../../../../lib/api';
import { can } from '../../../../../lib/auth/permissions';
import { useAuth } from '../../../../../providers/auth-provider';

function toGroups({ sources, pages }: SitePagesView): TreeNode[] {
  const websites = sources
    .filter((source) => source.kind === 'website')
    .map((source) => groupNode(source.id, source.host, buildPageTree(sourceTreePages(source, pages))));
  const external = sources
    .filter((source) => source.kind === 'external_page')
    .flatMap((source) => externalPageNodes(sourceTreePages(source, pages)));
  return [...websites, groupNode('external', 'דפים חיצוניים', external)].filter((group) => group.children.length > 0);
}

export default function SitePagesPage() {
  const { role } = useAuth();
  const { view, error, setError, load } = useSitePages();
  const [dialog, setDialog] = useState<PagesDialog>(null);
  const [opened, setOpened] = useState<TreePage | null>(null);
  const [busy, setBusy] = useState(false);
  const canEdit = can(role, 'workspace.settings.update');

  const groups = useMemo(() => (view ? toGroups(view) : []), [view]);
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

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <PagesHeader view={view} groups={groups} canEdit={canEdit} onCrawl={() => setDialog('crawl')} onAddExternal={() => setDialog('external')} />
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
      {view && groups.length === 0 ? <NoPages canEdit={canEdit} onCrawl={() => setDialog('crawl')} /> : null}
      {groups.length ? <PagesBrowser groups={groups} onOpen={setOpened} /> : null}
      {view && groups.length ? (
        <ScheduleSettings
          sources={view.sources}
          available={view.canMerge}
          disabled={!canEdit || busy}
          onChange={(sourceId, every) => void act(() => api.setSiteSchedule(sourceId, every))}
        />
      ) : null}
      <PagesDialogs
        view={view}
        dialog={dialog}
        onDialogChange={setDialog}
        opened={opened}
        onOpenedChange={setOpened}
        canEdit={canEdit}
        onReload={() => void load()}
      />
    </main>
  );
}

function NoPages({ canEdit, onCrawl }: { canEdit: boolean; onCrawl: () => void }) {
  return (
    <div className="space-y-4 rounded-md border p-6">
      <p className="max-w-[65ch] text-sm leading-6">
        כאן יופיעו דפי האתר שהמערכת קראה, כדי שתוכלו לראות מה היא יודעת על העסק ולתקן.
      </p>
      {canEdit ? (
        <Button type="button" onClick={onCrawl}>
          סריקת האתר
        </Button>
      ) : null}
    </div>
  );
}
