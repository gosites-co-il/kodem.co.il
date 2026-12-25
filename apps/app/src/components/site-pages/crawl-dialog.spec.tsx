import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SiteDiscoveryView, SitePagesView } from '@kodem/contracts';
import { api, createApiError } from '../../lib/api';
import { CrawlDialog } from './crawl-dialog';

jest.mock('../../lib/api', () => ({
  ...jest.requireActual('../../lib/api'),
  api: { discoverSitePages: jest.fn(), startSiteCrawl: jest.fn() },
}));
const discover = jest.mocked(api.discoverSitePages);
const start = jest.mocked(api.startSiteCrawl);
const HOME = 'https://site.co.il/';

const found = (more: Partial<SiteDiscoveryView> = {}): SiteDiscoveryView => ({
  source: { id: 'src', kind: 'website', baseUrl: HOME, host: 'site.co.il', lastCrawledAt: null, every: 'off', nextCrawlAt: null, crawl: null },
  complete: true,
  pages: [
    { url: HOME, title: 'בית', priority: 0, deleted: false },
    { url: `${HOME}services`, title: 'שירותים', priority: 0, deleted: false },
    { url: `${HOME}blog/1`, title: 'פוסט', priority: 2, deleted: false },
    { url: `${HOME}old`, title: 'ישן', priority: 1, deleted: true },
  ],
  ...more,
});
const view = (more: Partial<SitePagesView> = {}): SitePagesView => ({
  sources: [], pages: [{ id: 'p', sourceId: 'src', url: HOME, status: 'active' } as SitePagesView['pages'][number]],
  quota: { limit: 30, used: 0 }, canMerge: true, maxPagesPerCrawl: 30, ...more,
});
const startButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'סריקה' });

async function open(sitePages = view(), result = found()) {
  discover.mockResolvedValue(result);
  const onStarted = jest.fn();
  render(<CrawlDialog open onOpenChange={jest.fn()} view={sitePages} websiteUrl="site.co.il" onStarted={onStarted} />);
  fireEvent.click(screen.getByRole('button', { name: 'גילוי דפים' }));
  await screen.findByRole('tree');
  return onStarted;
}

afterEach(() => {
  cleanup();
  jest.resetAllMocks();
});

describe('CrawlDialog', () => {
  it('starts with all pages selected, except one that was deleted', async () => {
    start.mockResolvedValue({ crawl: {} as never });
    const onStarted = await open();
    expect(screen.getByText('נבחרו 3 · נשארו 30 החודש')).toBeTruthy();
    expect(screen.getByRole('treeitem', { name: /ישן/ }).textContent).toContain('נמחק בעבר');
    fireEvent.click(startButton());
    await waitFor(() => expect(onStarted).toHaveBeenCalled());
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ sourceId: 'src', mode: 'replace', urls: [HOME, `${HOME}services`, `${HOME}blog/1`] }));
  });

  it('selects the most useful pages when not all of them fit', async () => {
    start.mockResolvedValue({ crawl: {} as never });
    const { pages } = found();
    await open(view({ pages: [], maxPagesPerCrawl: 2 }), found({ pages: [pages[2], pages[1], pages[0]] }));
    fireEvent.click(startButton());
    await waitFor(() => expect(start).toHaveBeenCalled());
    expect(start.mock.calls[0][0].urls).toEqual([`${HOME}services`, HOME]);
  });

  it('keeps the pages chosen before selected, also one that discovery missed', async () => {
    start.mockResolvedValue({ crawl: {} as never });
    const stored = (path: string, more = {}) =>
      ({ id: path, sourceId: 'src', url: HOME + path, title: path, status: 'active', ...more }) as SitePagesView['pages'][number];
    await open(
      view({ pages: [stored('blog/1'), stored('landing'), stored('gone', { status: 'absent' }), stored('x', { sourceId: 'other' })] }),
    );
    fireEvent.click(startButton());
    await waitFor(() => expect(start).toHaveBeenCalled());
    expect(start.mock.calls[0][0].urls).toEqual([`${HOME}blog/1`, `${HOME}landing`, HOME, `${HOME}services`]);
    expect(screen.getByRole('treeitem', { name: /landing/ })).toBeTruthy();
  });

  it.each([
    [view({ quota: { limit: 30, used: 29 } }), /נשאר לכם דף אחד/],
    [view({ maxPagesPerCrawl: 1 }), /עד דף אחד בכל סריקה/],
  ])('does not start above a limit, and says why', async (sitePages, reason) => {
    await open(sitePages);
    expect(startButton().disabled).toBe(false);
    fireEvent.click(screen.getByRole('treeitem', { name: /שירותים/ }));
    expect(startButton().disabled).toBe(true);
    expect(screen.getByText(reason)).toBeTruthy();
    expect(start).not.toHaveBeenCalled();
  });

  it('sends one request for two clicks, and the same key after a lost answer', async () => {
    await open();
    start.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    fireEvent.click(startButton());
    fireEvent.click(startButton());
    await screen.findByRole('alert');
    expect(start).toHaveBeenCalledTimes(1);
    start.mockRejectedValueOnce(createApiError(403, 'נגמרה המכסה'));
    fireEvent.click(startButton());
    await screen.findByText('נגמרה המכסה');
    start.mockResolvedValue({ crawl: {} as never });
    fireEvent.click(startButton());
    await waitFor(() => expect(start).toHaveBeenCalledTimes(3));
    const keys = start.mock.calls.map(([input]) => input.idempotencyKey);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
  });

  it('explains that merge needs a paid plan', async () => {
    await open(view({ canMerge: false }));
    expect(screen.getByRole<HTMLButtonElement>('radio', { name: /הוספה למידע הקיים/ }).disabled).toBe(true);
    expect(screen.getByText('זמין בתוכניות בתשלום')).toBeTruthy();
  });

  it('adds a page of the same site by hand', async () => {
    await open();
    const add = (value: string) => {
      fireEvent.change(screen.getByLabelText('הוספת דף מהאתר'), { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'הוספה' }));
    };
    add('https://other.com/x');
    expect(screen.getByText('אפשר להוסיף כאן רק דפים מ-site.co.il')).toBeTruthy();
    add('/hidden');
    expect(screen.getByText('נבחרו 4 · נשארו 30 החודש')).toBeTruthy();
  });

  it('says how to unblock a site that gave no pages', async () => {
    discover.mockResolvedValue(found({ pages: [], complete: false }));
    render(<CrawlDialog open onOpenChange={jest.fn()} view={view()} websiteUrl="site.co.il" onStarted={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'גילוי דפים' }));
    expect(await screen.findByText(/KodemBot/)).toBeTruthy();
  });
});
