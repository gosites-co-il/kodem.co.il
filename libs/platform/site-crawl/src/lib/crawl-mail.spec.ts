import type { KodemEvent, NotificationPayload, SiteCrawlView, WorkspaceId } from '@kodem/contracts';
import { SiteCrawlNotFoundError } from '@kodem/database';
import { EVENT_TYPES } from '@kodem/events';
import { CrawlMailer } from './crawl-mail';

const WS = 'ws_1' as WorkspaceId;
const event = (type: string): KodemEvent =>
  ({ id: 'evt_1', type, workspaceId: WS, payload: { crawlId: 'c', sourceId: 's' }, timestamp: new Date() }) as unknown as KodemEvent;

function setup(options: { members?: string[]; queued?: string[]; failFor?: string; getCrawl?: () => Promise<SiteCrawlView> } = {}) {
  const sent: NotificationPayload[] = [];
  const mailer = new CrawlMailer({
    members: { listEmails: async () => options.members ?? ['a@x.co', 'b@x.co'] },
    outbox: { wasQueued: async (_ws, to, key) => key === 'evt_1' && (options.queued ?? []).includes(to) },
    workspaces: { findById: async () => ({ name: 'מספרת רון' }) },
    crawls: {
      getCrawl: options.getCrawl ?? (async () => ({ saved: 18, failed: 2, failures: [{ url: 'https://secret.co.il/x', reason: 'timeout' }] }) as SiteCrawlView),
    },
    notifications: {
      notify: async (payload) => {
        if (payload.to === options.failFor) throw new Error('smtp');
        sent.push(payload);
      },
    },
  });
  return { mailer, sent };
}

describe('CrawlMailer', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it.each([
    [EVENT_TYPES.SITE_CRAWL_COMPLETED, 'סריקת האתר הסתיימה'],
    [EVENT_TYPES.SITE_CRAWL_FAILED, 'סריקת האתר נכשלה'],
    [EVENT_TYPES.SITE_CRAWL_AWAITING_APPROVAL, 'סריקת האתר מחכה לאישור שלכם'],
  ])('%s writes to each member separately', async (type, subject) => {
    const { mailer, sent } = setup();
    await mailer.notify(event(type));
    expect(sent.map((mail) => [mail.to, mail.subject, mail.type])).toEqual([
      ['a@x.co', subject, 'system.notification'],
      ['b@x.co', subject, 'system.notification'],
    ]);
  });

  it.each([EVENT_TYPES.SITE_CRAWL_STARTED, EVENT_TYPES.SITE_CRAWL_CANCELED, EVENT_TYPES.SITE_PAGE_DELETED, EVENT_TYPES.MESSAGE_SENT])(
    '%s sends nothing',
    async (type) => {
      const { mailer, sent } = setup();
      await mailer.notify(event(type));
      expect(sent).toEqual([]);
    },
  );

  it('stays quiet after a scheduled crawl that found nothing new', async () => {
    const scheduled = (counts: object): KodemEvent => {
      const completed = event(EVENT_TYPES.SITE_CRAWL_COMPLETED);
      return { ...completed, payload: { crawlId: 'c', scheduled: true, added: 0, changed: 0, unchanged: 9, absent: 0, failed: 0, ...counts } };
    };
    const quiet = setup();
    await quiet.mailer.notify(scheduled({}));
    expect(quiet.sent).toEqual([]);
    const news = setup();
    await news.mailer.notify(scheduled({ changed: 1 }));
    expect(news.sent).toHaveLength(2);
  });

  it('says what happened, without any address or text of the site', async () => {
    const { mailer, sent } = setup();
    await mailer.notify(event(EVENT_TYPES.SITE_CRAWL_COMPLETED));
    const { content } = sent[0];
    const body = content?.paragraphs.join('\n') ?? '';
    expect(body).toContain('מספרת רון');
    expect(body).toContain('18');
    expect(body).toContain('2');
    expect(content?.action?.url).toMatch(/\/workspace\/business\/pages\?workspaceId=ws_1$/);
    expect(JSON.stringify(sent[0])).not.toContain('secret.co.il');
  });

  it('skips guests and whoever already has this email', async () => {
    const { mailer, sent } = setup({ members: ['guest_1@guest.kodem.local', 'a@x.co', 'b@x.co'], queued: ['a@x.co'] });
    await mailer.notify(event(EVENT_TYPES.SITE_CRAWL_FAILED));
    expect(sent.map((mail) => mail.to)).toEqual(['b@x.co']);
  });

  it('goes on after a failed delivery', async () => {
    const { mailer, sent } = setup({ failFor: 'a@x.co' });
    await expect(mailer.notify(event(EVENT_TYPES.SITE_CRAWL_FAILED))).resolves.toBeUndefined();
    expect(sent.map((mail) => mail.to)).toEqual(['b@x.co']);
  });

  it('has nothing to say about a crawl that was deleted meanwhile', async () => {
    const { mailer, sent } = setup({ getCrawl: async () => Promise.reject(new SiteCrawlNotFoundError()) });
    await expect(mailer.notify(event(EVENT_TYPES.SITE_CRAWL_COMPLETED))).resolves.toBeUndefined();
    expect(sent).toEqual([]);
  });
});
