import type { ExportPage, WorkspaceId } from '@kodem/contracts';
import type { ExportJob } from '@kodem/database';
import type { PageStore } from './blob-page-store';
import { SiteExportService } from './site-export.service';

const signal = new AbortController().signal;
const page = (n: number): ExportPage => ({ id: `p${String(n).padStart(4, '0')}`, url: `https://s.co.il/p${n}`, title: `T${n}`, text: `טקסט ${n}`, language: 'he', fetchedAt: '2026-12-24T10:00:00.000Z' });

class MemoryStore implements PageStore {
  files = new Map<string, string>();
  failing = false;
  async list(prefix: string) {
    return [...this.files.keys()].filter((path) => path.startsWith(prefix));
  }
  async put(path: string, body: string) {
    if (this.failing) throw new Error('storage is away');
    this.files.set(path, body);
  }
  async remove(path: string) {
    this.files.delete(path);
  }
}

function setup(pages: ExportPage[]) {
  const job: ExportJob = { workspaceId: 'ws_1' as WorkspaceId, sourceId: 'src_1', revision: 1, attempt: 1 };
  const store = new MemoryStore();
  const waiting = [job];
  const log: string[] = [];
  const current = { pages };
  const service = new SiteExportService({
    store,
    repo: {
      claimExport: async () => waiting.shift() ?? null,
      exportPages: async (_job, after, take) => current.pages.filter((item) => !after || item.id > after).slice(0, take),
      completeExport: async () => void log.push('completed'),
      retryExport: async () => void log.push('retry'),
    },
  });
  const run = async (stop = signal) => {
    waiting[0] = job;
    return service.exportNext(stop);
  };
  return { service, store, run, log, current };
}

describe('SiteExportService', () => {
  it('writes all active pages and an index', async () => {
    const t = setup(Array.from({ length: 230 }, (_, n) => page(n)));
    expect(await t.run()).toBe(true);
    expect(t.store.files.size).toBe(231);
    expect(JSON.parse(t.store.files.get('sites/ws_1/src_1/index.json') ?? '').pages).toHaveLength(230);
    expect(t.log).toEqual(['completed']);
    expect(await t.service.exportNext(signal)).toBe(false);
  });

  it('removes a page that is no longer active, and nothing of other customers', async () => {
    const t = setup([page(1), page(2)]);
    t.store.files.set('sites/ws_2/src_1/other.md', 'x');
    t.store.files.set('sites/ws_1/src_12/other.md', 'x');
    await t.run();
    t.current.pages = [page(2)];
    await t.run();
    expect([...t.store.files.keys()].filter((path) => path.startsWith('sites/ws_1/src_1/'))).toEqual([
      expect.stringContaining('/p2-'), 'sites/ws_1/src_1/index.json',
    ]);
    expect(t.store.files.size).toBe(4);
  });

  it('removes the whole folder when no page is left', async () => {
    const t = setup([page(1)]);
    await t.run();
    t.current.pages = [];
    await t.run();
    expect(t.store.files.size).toBe(0);
  });

  it('is tried again when the storage fails, and deletes nothing meanwhile', async () => {
    const t = setup([page(1)]);
    t.store.files.set('sites/ws_1/src_1/old.md', 'x');
    t.store.failing = true;
    await expect(t.run()).rejects.toThrow('storage is away');
    expect(t.log).toEqual(['retry']);
    expect([...t.store.files.keys()]).toEqual(['sites/ws_1/src_1/old.md']);
  });

  it('takes nothing on shutdown', async () => {
    const t = setup([page(1)]);
    expect(await t.run(AbortSignal.abort())).toBe(false);
    expect(t.store.files.size).toBe(0);
  });
});
