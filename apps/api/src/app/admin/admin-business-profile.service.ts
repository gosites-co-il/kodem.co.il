import { Injectable } from '@nestjs/common';
import {
  ADMIN_PROFILE_DAYS,
  type AdminBusinessProfile,
  type UserId,
  type WorkspaceId,
} from '@kodem/contracts';
import { AdminBusinessProfileRepository } from '@kodem/database';
import { BillingRecordService } from '@kodem/platform/billing';
import {
  defaultPlanCatalog,
  resolvePlan,
  SubscriptionService,
} from '@kodem/platform/subscription';
import { UsageService } from '@kodem/platform/usage';
import { AdminService } from './admin.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const israelDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' });

@Injectable()
export class AdminBusinessProfileService {
  private readonly repo = new AdminBusinessProfileRepository();
  private readonly subscriptions = new SubscriptionService();
  private readonly usage = new UsageService();
  private readonly billing = new BillingRecordService();

  constructor(private readonly admin: AdminService) {}

  async get(id: WorkspaceId): Promise<AdminBusinessProfile> {
    const detail = await this.admin.workspaceDetail(id);
    const now = new Date();
    const since = new Date(now.getTime() - ADMIN_PROFILE_DAYS * DAY_MS);

    const [business, customer, ownedWorkspaces, subscription, billing, stats, inbound, setup] =
      await Promise.all([
        this.repo.business(id),
        this.repo.customer(detail.owner.id),
        this.repo.ownedWorkspaces(detail.owner.id),
        this.subscription(id, detail.memberCount),
        this.billing.summary(id),
        this.repo.stats(id, since),
        this.repo.inboundByDay(id, since),
        this.repo.setup(id),
      ]);
    if (!customer) throw new Error('הבעלים לא נמצאו');

    return {
      ...detail,
      business,
      customer,
      ownedWorkspaces,
      subscription,
      billing,
      stats: {
        ...stats,
        dailyInbound: lastDays(now).map((date) => ({ date, count: inbound.get(date) ?? 0 })),
      },
      ...setup,
    };
  }

  async createBillingRecord(id: WorkspaceId, input: unknown, actorId: UserId): Promise<AdminBusinessProfile> {
    await this.admin.workspaceDetail(id);
    await this.billing.create(id, input, actorId);
    return this.get(id);
  }

  async updateBillingRecord(
    id: WorkspaceId,
    recordId: string,
    input: unknown,
    actorId: UserId,
  ): Promise<AdminBusinessProfile> {
    await this.billing.update(id, recordId, input, actorId);
    return this.get(id);
  }

  async deleteBillingRecord(id: WorkspaceId, recordId: string, actorId: UserId): Promise<AdminBusinessProfile> {
    await this.billing.remove(id, recordId, actorId);
    return this.get(id);
  }

  private async subscription(
    id: WorkspaceId,
    memberCount: number,
  ): Promise<AdminBusinessProfile['subscription']> {
    const [stored, period] = await Promise.all([
      this.subscriptions.getByWorkspace(id),
      this.usage.period(id),
    ]);
    const [plan, aiRequests] = await Promise.all([
      resolvePlan(defaultPlanCatalog(), stored?.planId),
      this.usage.countInPeriod(id, 'ai_requests', period.start),
    ]);
    return {
      status: stored?.status ?? 'active',
      since: stored ? new Date(stored.createdAt).toISOString() : null,
      priceMonthly: plan.priceMonthly,
      vatIncluded: plan.vatIncluded,
      periodStart: period.start.toISOString(),
      periodEnd: period.end.toISOString(),
      // Only what is really counted; `events` is not tracked in daily use.
      usage: [
        { metric: 'ai_requests', used: aiRequests, limit: plan.limits.ai_requests },
        { metric: 'members', used: memberCount, limit: plan.limits.members },
      ],
      modules: [...plan.modules],
    };
  }
}

/** The last 30 Israel calendar days, oldest first, today included. */
function lastDays(now: Date): string[] {
  const today = new Date(`${israelDay.format(now)}T12:00:00Z`).getTime();
  return Array.from({ length: ADMIN_PROFILE_DAYS }, (_, i) =>
    new Date(today - (ADMIN_PROFILE_DAYS - 1 - i) * DAY_MS).toISOString().slice(0, 10),
  );
}
