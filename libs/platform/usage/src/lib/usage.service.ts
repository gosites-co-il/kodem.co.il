import {
  currentUsagePeriod,
  type TrackUsageInput,
  type UsageEvent,
  type UsageMetric,
  type WorkspaceId,
} from '@kodem/contracts';
import { UsageEventRepository as DbUsageEventRepository } from '@kodem/database';
import { MailRouter, appLink } from '@kodem/platform/notifications';
import {
  EntitlementsService,
  SubscriptionService,
  UsageLimitExceededError,
} from '@kodem/platform/subscription';

export interface UsageEventRepository {
  create(input: TrackUsageInput): Promise<UsageEvent>;
  sumQuantity(
    workspaceId: WorkspaceId,
    metric: UsageMetric,
    since: Date,
  ): Promise<number>;
  /** Whether the owner was already told this period that the limit was reached. */
  hasLimitNotice?(workspaceId: WorkspaceId, metric: UsageMetric, since: Date): Promise<boolean>;
}

/** Tells the workspace owner that a limit was reached. Best effort. */
export type UsageLimitNotifier = (input: {
  workspaceId: WorkspaceId;
  metric: UsageMetric;
  limit: number;
  periodEnd: Date;
}) => Promise<void>;

const METRIC_LABELS: Partial<Record<UsageMetric, string>> = {
  ai_requests: 'בקשות AI',
  members: 'חברי צוות',
  site_pages: 'דפי אתר בחודש',
};

/** Default notifier: one email to the workspace owner. */
export function emailLimitNotifier(
  ownerEmail: (workspaceId: WorkspaceId) => Promise<string | undefined> = (id) =>
    new DbUsageEventRepository().ownerEmail(id),
  mail: Pick<MailRouter, 'deliver'> = new MailRouter(),
): UsageLimitNotifier {
  return async ({ workspaceId, metric, limit, periodEnd }) => {
    const to = await ownerEmail(workspaceId);
    if (!to) return;
    const label = METRIC_LABELS[metric] ?? metric;
    const renews = periodEnd.toLocaleDateString('he-IL', { day: 'numeric', month: 'long' });
    await mail.deliver({
      type: 'system.notification',
      to,
      subject: metric === 'ai_requests' ? 'הסוכן עבר למענה בסיסי עד סוף החודש' : `הגעתם למגבלת ${label}`,
      workspaceId,
      data: { metric, limit, renews },
      content: {
        paragraphs: [
          metric === 'ai_requests'
            ? `ניצלתם את ${limit} ${label} של החודש. עד ${renews} הסוכן עונה רק מתוך הידע השמור (בלי AI) ומעביר אליכם שאלות אחרות. אפשר לשדרג את התוכנית כדי להמשיך מיד.`
            : `ניצלתם את ${limit} ${label} בתוכנית. אפשר לשדרג את התוכנית כדי להוסיף.`,
        ],
        action: { label: 'להגדרות התוכנית', url: appLink('/workspace/settings', { workspaceId }) },
      },
    });
  };
}

const FALLBACK_PERIOD_MS = 30 * 24 * 60 * 60 * 1000;

export class UsageService {
  private readonly usageRepo: UsageEventRepository;
  private readonly entitlements: EntitlementsService;
  private readonly subscriptions: SubscriptionService;

  private readonly notifyLimit: UsageLimitNotifier | null;

  constructor(
    usageRepo?: UsageEventRepository,
    entitlements?: EntitlementsService,
    subscriptions?: SubscriptionService,
    notifyLimit?: UsageLimitNotifier | null,
  ) {
    this.usageRepo = usageRepo ?? new DbUsageEventRepository();
    this.entitlements = entitlements ?? new EntitlementsService();
    this.subscriptions = subscriptions ?? new SubscriptionService();
    this.notifyLimit = notifyLimit === undefined ? emailLimitNotifier() : notifyLimit;
  }

  async track(input: TrackUsageInput): Promise<UsageEvent> {
    return this.usageRepo.create({
      ...input,
      quantity: input.quantity ?? 1,
    });
  }

  async countInPeriod(
    workspaceId: WorkspaceId,
    metric: UsageMetric,
    since: Date,
  ): Promise<number> {
    return this.usageRepo.sumQuantity(workspaceId, metric, since);
  }

  /** The current monthly period, anchored on the subscription's start. */
  async period(workspaceId: WorkspaceId, now: Date = new Date()): Promise<{ start: Date; end: Date }> {
    const subscription =
      await this.subscriptions.getByWorkspace(workspaceId);
    if (subscription?.currentPeriodStart) {
      return currentUsagePeriod(new Date(subscription.currentPeriodStart), now);
    }
    return { start: new Date(now.getTime() - FALLBACK_PERIOD_MS), end: now };
  }

  async periodStart(workspaceId: WorkspaceId): Promise<Date> {
    return (await this.period(workspaceId)).start;
  }

  /** Assert plan period limit using UsageEvent totals, then record usage. */
  async assertAndTrack(
    input: TrackUsageInput,
  ): Promise<UsageEvent> {
    const quantity = input.quantity ?? 1;
    const { start: since, end } = await this.period(input.workspaceId);
    const current = await this.countInPeriod(
      input.workspaceId,
      input.metric,
      since,
    );
    try {
      await this.entitlements.assertLimit(
        input.workspaceId,
        input.metric,
        current + quantity - 1,
      );
    } catch (err) {
      if (err instanceof UsageLimitExceededError) {
        await this.noticeOnce(input.workspaceId, input.metric, err.limit, since, end);
      }
      throw err;
    }
    return this.track({ ...input, quantity });
  }

  /**
   * Tell the owner once per period, recorded as a zero-quantity usage event
   * so it does not change the count. Never fails the caller.
   */
  private async noticeOnce(
    workspaceId: WorkspaceId,
    metric: UsageMetric,
    limit: number,
    since: Date,
    periodEnd: Date,
  ): Promise<void> {
    if (!this.notifyLimit || !this.usageRepo.hasLimitNotice) return;
    try {
      if (await this.usageRepo.hasLimitNotice(workspaceId, metric, since)) return;
      await this.usageRepo.create({ workspaceId, metric, quantity: 0, metadata: { limitReached: true } });
      await this.notifyLimit({ workspaceId, metric, limit, periodEnd });
    } catch (err) {
      console.error('[usage] limit notice failed', err);
    }
  }
}
