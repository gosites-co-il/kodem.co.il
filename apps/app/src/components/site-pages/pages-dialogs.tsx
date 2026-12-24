import type { SitePagesView } from '@kodem/contracts';
import { useAuth } from '../../providers/auth-provider';
import { AddExternalDialog } from './add-external-dialog';
import type { TreePage } from './build-page-tree';
import { CrawlDialog } from './crawl-dialog';
import { PageDetails } from './page-details';

export type PagesDialog = 'crawl' | 'external' | null;

/** Everything that opens over the pages screen. */
export function PagesDialogs({
  view,
  dialog,
  onDialogChange,
  opened,
  onOpenedChange,
  canEdit,
  onReload,
}: {
  view: SitePagesView | null;
  dialog: PagesDialog;
  onDialogChange: (dialog: PagesDialog) => void;
  opened: TreePage | null;
  onOpenedChange: (page: TreePage | null) => void;
  canEdit: boolean;
  onReload: () => void;
}) {
  const { workspace } = useAuth();

  function closeAndReload() {
    onDialogChange(null);
    onReload();
  }

  return (
    <>
      {view && dialog === 'crawl' ? (
        <CrawlDialog
          open
          onOpenChange={(open) => (open ? undefined : onDialogChange(null))}
          view={view}
          websiteUrl={workspace?.websiteUrl ?? view.sources.find((source) => source.kind === 'website')?.baseUrl ?? ''}
          onStarted={closeAndReload}
        />
      ) : null}
      {dialog === 'external' ? (
        <AddExternalDialog
          open
          onOpenChange={(open) => (open ? undefined : closeAndReload())}
          onStarted={closeAndReload}
        />
      ) : null}
      {opened ? (
        <PageDetails
          page={opened}
          canEdit={canEdit}
          onClose={() => onOpenedChange(null)}
          onDeleted={() => {
            onOpenedChange(null);
            onReload();
          }}
        />
      ) : null}
    </>
  );
}
