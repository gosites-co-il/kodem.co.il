import type { Workspace, WorkspaceId } from '@kodem/contracts';
import type { SiteCrawlRepository } from '@kodem/database';
import { FirstCrawl } from './first-crawl';

const now = new Date('2026-12-25T10:00:00Z');

function setup() {
  const requestFirstCrawl = jest.fn(async () => true);
  const request = (websiteUrl: string | null, setupData: Workspace['setupData'] = { businessApproved: true }) =>
    new FirstCrawl({ requestFirstCrawl } as unknown as SiteCrawlRepository).request(
      { id: 'ws' as WorkspaceId, websiteUrl: websiteUrl ?? undefined, setupData },
      now,
    );
  return { request, requestFirstCrawl };
}

describe('FirstCrawl', () => {
  it.each(['site.co.il', 'http://site.co.il/', 'https://site.co.il/he', 'https://site.co.il/index.html', 'https://site.co.il/?utm_source=x'])(
    'asks to crawl %s from its home page',
    async (url) => {
      const { request, requestFirstCrawl } = setup();
      expect(await request(url)).toBe(true);
      expect(requestFirstCrawl).toHaveBeenCalledWith({ workspaceId: 'ws', baseUrl: 'https://site.co.il/', host: 'site.co.il' }, now);
    },
  );

  it.each([null, '', 'not a url', 'localhost', 'https://10.0.0.1/', 'https://www.facebook.com/mybiz', 'https://linktr.ee/mybiz', 'https://me.wixsite.com/mysite'])(
    'does nothing for %s',
    async (url) => {
      const { request, requestFirstCrawl } = setup();
      expect(await request(url)).toBe(false);
      expect(requestFirstCrawl).not.toHaveBeenCalled();
    },
  );

  it('waits for a guest to sign up, and for the business to be approved', async () => {
    const { request, requestFirstCrawl } = setup();
    expect(await request('site.co.il', { businessApproved: true, guest: true })).toBe(false);
    expect(await request('site.co.il', {})).toBe(false);
    expect(requestFirstCrawl).not.toHaveBeenCalled();
  });
});
