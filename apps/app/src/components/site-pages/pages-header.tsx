import { useMemo } from 'react';
import Link from 'next/link';
import type { SitePagesView } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { ROUTES } from '../../lib/constants';
import { pagesOf, type PageState, type TreeNode } from './build-page-tree';

/** When the pages were read, what is new about them, and the actions on all of them. */
export function PagesHeader({
  view,
  groups,
  canEdit,
  onCrawl,
  onAddExternal,
}: {
  view: SitePagesView | null;
  groups: TreeNode[];
  canEdit: boolean;
  onCrawl: () => void;
  onAddExternal: () => void;
}) {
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
  const date = view ? lastCrawled(view) : null;

  return (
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
          <Button type="button" variant="outline" onClick={onAddExternal}>
            הוספת דף
          </Button>
          {groups.length ? (
            <Button type="button" onClick={onCrawl}>
              סריקה חוזרת
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function lastCrawled({ sources }: SitePagesView): string | null {
  const latest = Math.max(0, ...sources.map((source) => (source.lastCrawledAt ? Date.parse(source.lastCrawledAt) : 0)));
  return latest ? new Date(latest).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }) : null;
}
