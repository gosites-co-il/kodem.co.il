import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { SiteCrawlView, SiteSourceView } from '@kodem/contracts';
import { CrawlStatus } from './crawl-status';

const source = (crawl: Partial<SiteCrawlView>): SiteSourceView => ({
  id: 's', kind: 'website', baseUrl: 'https://site.co.il/', host: 'site.co.il', lastCrawledAt: null, every: 'off', nextCrawlAt: null,
  crawl: {
    id: 'c', sourceId: 's', status: 'running', mode: 'replace', total: 40, processed: 12, saved: 10, failed: 2,
    failures: [], errorCode: null, finishedAt: null, analysis: null, ...crawl,
  },
});
const show = (crawl: Partial<SiteCrawlView>, canEdit = true) => {
  const actions = { onCancel: jest.fn(), onPublish: jest.fn() };
  const { container } = render(<CrawlStatus source={source(crawl)} canEdit={canEdit} busy={false} {...actions} />);
  return { ...actions, container };
};
afterEach(cleanup);

describe('CrawlStatus', () => {
  it('shows the progress and lets the owner stop', () => {
    const { onCancel } = show({});
    expect(screen.getByText('סורקים את site.co.il: 12 מתוך 40')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ביטול' }));
    expect(onCancel).toHaveBeenCalledWith('c');
  });

  it('lets the owner decide when many pages failed', () => {
    const { onCancel, onPublish } = show({ status: 'awaiting_approval', failures: [{ url: 'https://site.co.il/a', reason: 'timeout' }] });
    expect(screen.getByText('האתר לא ענה בזמן')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'הפעלה בכל זאת' }));
    fireEvent.click(screen.getByRole('button', { name: 'השארת המידע הקיים' }));
    expect(onPublish).toHaveBeenCalledWith('c');
    expect(onCancel).toHaveBeenCalledWith('c');
  });

  it('gives no decision to someone who may not edit', () => {
    show({ status: 'awaiting_approval' }, false);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says what to do about a site that blocks us', () => {
    show({ status: 'failed', errorCode: 'no_pages_succeeded', failures: [{ url: 'https://site.co.il/', reason: 'bot_challenge' }] });
    expect(screen.getByText(/האתר חסם את הסורק שלנו/)).toBeTruthy();
    expect(screen.getByRole('link').getAttribute('href')).toBe('https://kodem.co.il/bot');
  });

  it('shows nothing after a clean crawl', () => {
    expect(show({ status: 'done' }).container.textContent).toBe('');
  });
});
