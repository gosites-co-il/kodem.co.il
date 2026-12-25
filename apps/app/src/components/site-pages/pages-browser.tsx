import { useMemo, useState } from 'react';
import { Button } from '@kodem/design-system/components/ui/button';
import { Input } from '@kodem/design-system/components/ui/input';
import { filterTree, type PageState, type TreeNode, type TreePage } from './build-page-tree';
import { PageTree } from './page-tree';

const FILTERS: { label: string; states: PageState[] | null }[] = [
  { label: 'הכול', states: null },
  { label: 'השתנו', states: ['new', 'changed'] },
  { label: 'נכשלו', states: ['failed'] },
  { label: 'לא קיימים', states: ['absent'] },
];

/** The tree of all pages, with search and a filter by state. */
export function PagesBrowser({ groups, onOpen }: { groups: TreeNode[]; onOpen: (page: TreePage) => void }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState(FILTERS[0]);
  const query = search.trim().toLowerCase();
  const filtering = Boolean(query) || filter.states !== null;
  const shown = useMemo(() => {
    if (!filtering) return groups;
    return filterTree(groups, (page) => {
      if (filter.states && !(page.state && filter.states.includes(page.state))) return false;
      return !query || `${page.title ?? ''} ${page.url} ${readable(page.url)}`.toLowerCase().includes(query);
    });
  }, [groups, filtering, filter, query]);

  return (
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
        <PageTree label="דפי האתר" nodes={shown} onOpen={onOpen} expandAll={filtering} />
      ) : (
        <p className="text-sm text-muted-foreground">אין דפים שמתאימים לחיפוש.</p>
      )}
    </>
  );
}

function readable(url: string): string {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}
