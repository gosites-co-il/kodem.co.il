import type { ExportPage } from '@kodem/contracts';
import { SiteExportRepository, type ExportJob } from '@kodem/database';
import type { PageStore } from './blob-page-store';
import { exportFolder, indexFile, pageFile } from './page-export';

const LOAD_SIZE = 100;
const PARALLEL = 8;

type Repo = Pick<SiteExportRepository, 'claimExport' | 'exportPages' | 'completeExport' | 'retryExport'>;

/**
 * Keeps a copy of the active pages as files, for other services. The database
 * stays the source: a folder is made equal to it, also when nothing is left there.
 */
export class SiteExportService {
  private readonly store: PageStore;
  private readonly repo: Repo;

  constructor(deps: { store: PageStore; repo?: Repo }) {
    this.store = deps.store;
    this.repo = deps.repo ?? new SiteExportRepository();
  }

  /** One source. False when none waits. */
  async exportNext(shutdown: AbortSignal): Promise<boolean> {
    if (shutdown.aborted) return false;
    const job = await this.repo.claimExport();
    if (!job) return false;
    try {
      await this.syncFolder(job, shutdown);
    } catch (error) {
      await this.repo.retryExport(job);
      throw error;
    }
    await this.repo.completeExport(job);
    return true;
  }

  private async syncFolder(job: ExportJob, shutdown: AbortSignal): Promise<void> {
    const folder = exportFolder(job.workspaceId, job.sourceId);
    const stale = new Set(await this.store.list(folder));
    const write = async ({ path, body }: { path: string; body: string }) => {
      await this.store.put(path, body);
      stale.delete(path);
    };

    const listed: Omit<ExportPage, 'id' | 'text'>[] = [];
    let after: string | null = null;
    for (;;) {
      const pages: ExportPage[] = await this.repo.exportPages(job, after, LOAD_SIZE);
      await inParallel(pages, shutdown, (page) => write(pageFile(folder, page)));
      listed.push(...pages.map(({ url, title, language, fetchedAt }) => ({ url, title, language, fetchedAt })));
      if (pages.length < LOAD_SIZE) break;
      after = pages[pages.length - 1].id;
    }
    if (listed.length) await write(indexFile(folder, listed, new Date().toISOString()));
    await inParallel([...stale], shutdown, (path) => this.store.remove(path));
  }
}

async function inParallel<T>(items: T[], shutdown: AbortSignal, work: (item: T) => Promise<void>): Promise<void> {
  for (let start = 0; start < items.length; start += PARALLEL) {
    shutdown.throwIfAborted();
    await Promise.all(items.slice(start, start + PARALLEL).map(work));
  }
}
