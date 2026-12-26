import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { SiteCrawlView, SiteSourceView } from '@kodem/contracts';
import { CrawlStatus, isAnalyzing } from './crawl-status';

const source = (crawl: Partial<SiteCrawlView>): SiteSourceView => ({
  id: 's', kind: 'website', baseUrl: 'https://site.co.il/', host: 'site.co.il', lastCrawledAt: null, every: 'off', nextCrawlAt: null,
  crawl: {
    id: 'c', sourceId: 's', status: 'running', mode: 'replace', total: 40, processed: 12, saved: 10, failed: 2,
    failures: [], errorCode: null, finishedAt: null, analysis: null, automatic: false, ...crawl,
  },
});
const show = (crawl: Partial<SiteCrawlView>, canEdit = true, lastCrawledAt: string | null = null) => {
  const actions = { onCancel: jest.fn(), onPublish: jest.fn(), onRemove: jest.fn() };
  const { container } = render(<CrawlStatus source={{ ...source(crawl), lastCrawledAt }} canEdit={canEdit} busy={false} {...actions} />);
  return { ...actions, container };
};
afterEach(cleanup);

describe('CrawlStatus', () => {
  it('shows the progress and lets the owner stop', () => {
    const { onCancel } = show({});
    expect(screen.getByText('נסרקו 12 מתוך 40 דפים ב-site.co.il')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ביטול' }));
    expect(onCancel).toHaveBeenCalledWith('c');
  });

  it('says that a crawl started by itself', () => {
    show({ automatic: true });
    expect(screen.getByText(/הסריקה התחילה אוטומטית/)).toBeTruthy();
    cleanup();
    show({});
    expect(screen.queryByText(/הסריקה התחילה אוטומטית/)).toBeNull();
  });

  it('announces a first crawl that did not start yet', () => {
    const actions = { onCancel: jest.fn(), onPublish: jest.fn(), onRemove: jest.fn() };
    const waiting = { ...source({}), crawl: null, nextCrawlAt: '2026-12-25T10:00:00Z' };
    const { rerender, container } = render(<CrawlStatus source={waiting} canEdit busy={false} {...actions} />);
    expect(screen.getByText(/site.co.il תתחיל בעוד רגע/)).toBeTruthy();
    rerender(<CrawlStatus source={{ ...waiting, every: 'monthly' }} canEdit busy={false} {...actions} />);
    expect(container.textContent).toBe('');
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

  it('lets the owner remove a site that was never read', () => {
    const failed = { status: 'failed', errorCode: 'no_pages_succeeded' } as const;
    const { onRemove } = show(failed);
    fireEvent.click(screen.getByRole('button', { name: 'הסרה מהרשימה' }));
    expect(onRemove).toHaveBeenCalledWith('s');
    cleanup();
    show(failed, false);
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    show(failed, true, '2026-12-01T00:00:00Z');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('follows the analysis of the content', () => {
    show({ status: 'done', analysis: 'running' });
    expect(screen.getByText('מנתחים את התוכן של site.co.il')).toBeTruthy();
    cleanup();
    show({ status: 'done', analysis: 'done' });
    expect(screen.getByRole('link', { name: 'לבדיקת המידע שמצאנו' }).getAttribute('href')).toBe('/workspace/business');
    expect(screen.queryByText(/חלק מהדפים/)).toBeNull();
    cleanup();
    show({ status: 'done', analysis: 'partial' });
    expect(screen.getByText(/חלק מהדפים לא נותחו/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'לבדיקת המידע שמצאנו' })).toBeTruthy();
    cleanup();
    show({ status: 'done', analysis: 'failed' });
    expect(screen.getByText(/לא הצלחנו לנתח את התוכן/)).toBeTruthy();
  });

  it('asks for the business details that the analysis waits for, without polling', () => {
    show({ status: 'done', analysis: 'waiting_for_profile' });
    expect(screen.getByRole('link', { name: 'השלימו את פרטי העסק' }).getAttribute('href')).toBe('/setup');
    expect(screen.queryByText(/לא הצלחנו/)).toBeNull();
    expect(isAnalyzing(source({ analysis: 'waiting_for_profile' }).crawl)).toBe(false);
  });

  it('shows nothing after a clean crawl', () => {
    expect(show({ status: 'done' }).container.textContent).toBe('');
  });
});
