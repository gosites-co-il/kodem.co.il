import { ENTRY_ROUTES, type KodemEvent, type NotificationPayload, type SiteCrawlView, type WorkspaceId } from '@kodem/contracts';
import {
  MemberRepository,
  NotificationOutboxRepository,
  SiteCrawlNotFoundError,
  SiteCrawlRepository,
  WorkspaceRepository,
} from '@kodem/database';
import { EVENT_TYPES } from '@kodem/events';
import { NotificationService, appLink } from '@kodem/platform/notifications';

interface Message {
  subject: string;
  /** Counts only: an email must not carry addresses or text of the site. */
  body: (crawl: SiteCrawlView) => string[];
  action: string;
}

const MESSAGES: ReadonlyMap<string, Message> = new Map([
  [
    EVENT_TYPES.SITE_CRAWL_COMPLETED,
    {
      subject: 'סריקת האתר הסתיימה',
      body: ({ saved, failed }) => [`דפים שנסרקו בהצלחה: ${saved}. דפים שנכשלו: ${failed}.`],
      action: 'לדפי האתר',
    },
  ],
  [
    EVENT_TYPES.SITE_CRAWL_FAILED,
    {
      subject: 'סריקת האתר נכשלה',
      body: ({ saved, failed }) => [
        `דפים שנסרקו בהצלחה: ${saved}. דפים שנכשלו: ${failed}.`,
        'המידע הקיים לא השתנה. במסך דפי האתר אפשר לראות את הסיבה ולנסות שוב.',
      ],
      action: 'לדפי האתר',
    },
  ],
  [
    EVENT_TYPES.SITE_CRAWL_AWAITING_APPROVAL,
    {
      subject: 'סריקת האתר מחכה לאישור שלכם',
      body: ({ saved, failed }) => [
        `דפים שנסרקו בהצלחה: ${saved}. דפים שנכשלו: ${failed}.`,
        'הרבה דפים נכשלו, ולכן המידע הקיים עדיין פעיל. אפשר להחליף אותו במה שנסרק, או להשאיר אותו.',
      ],
      action: 'להחלטה',
    },
  ],
]);

/** A scheduled crawl that found the site as it was. */
function isUneventful(payload: Record<string, unknown>): boolean {
  return payload['scheduled'] === true && ['added', 'changed', 'absent', 'failed'].every((count) => payload[count] === 0);
}

export interface CrawlMailerDeps {
  members?: { listEmails(workspaceId: WorkspaceId): Promise<string[]> };
  outbox?: { wasQueued(workspaceId: WorkspaceId, to: string, key: string): Promise<boolean> };
  workspaces?: { findById(workspaceId: WorkspaceId): Promise<{ name: string } | null> };
  crawls?: { getCrawl(workspaceId: WorkspaceId, crawlId: string): Promise<SiteCrawlView> };
  notifications?: { notify(payload: NotificationPayload): Promise<unknown> };
}

/** Tells everyone in the workspace that a crawl ended, once per person. */
export class CrawlMailer {
  private readonly members: NonNullable<CrawlMailerDeps['members']>;
  private readonly outbox: NonNullable<CrawlMailerDeps['outbox']>;
  private readonly workspaces: NonNullable<CrawlMailerDeps['workspaces']>;
  private readonly crawls: NonNullable<CrawlMailerDeps['crawls']>;
  private readonly notifications: NonNullable<CrawlMailerDeps['notifications']>;

  constructor(deps: CrawlMailerDeps = {}) {
    this.members = deps.members ?? new MemberRepository();
    this.outbox = deps.outbox ?? new NotificationOutboxRepository();
    this.workspaces = deps.workspaces ?? new WorkspaceRepository();
    this.crawls = deps.crawls ?? new SiteCrawlRepository();
    this.notifications = deps.notifications ?? new NotificationService();
  }

  /** Safe to repeat for the same event. Ignores events that need no email. */
  async notify(event: KodemEvent): Promise<void> {
    const message = MESSAGES.get(event.type);
    const payload = (event.payload ?? {}) as Record<string, unknown>;
    const { crawlId } = payload;
    if (!message || typeof crawlId !== 'string' || isUneventful(payload)) return;

    const { workspaceId } = event;
    const [crawl, workspace] = await Promise.all([
      this.crawls.getCrawl(workspaceId, crawlId).catch((error: unknown) => {
        if (error instanceof SiteCrawlNotFoundError) return null;
        throw error;
      }),
      this.workspaces.findById(workspaceId),
    ]);
    if (!crawl || !workspace) return;

    for (const to of await this.members.listEmails(workspaceId)) {
      if (to.endsWith('@guest.kodem.local')) continue;
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- a background job that keeps the load low
      if (await this.outbox.wasQueued(workspaceId, to, event.id)) continue;
      try {
        await this.notifications.notify({
          type: 'system.notification',
          to,
          subject: message.subject,
          workspaceId,
          data: { key: event.id },
          content: {
            paragraphs: [`${message.subject}: ${workspace.name}`, ...message.body(crawl)],
            action: { label: message.action, url: appLink(ENTRY_ROUTES.workspaceBusinessPages, { workspaceId }) },
          },
        });
      } catch (error) {
        console.error(`Crawl email failed for event ${event.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}
