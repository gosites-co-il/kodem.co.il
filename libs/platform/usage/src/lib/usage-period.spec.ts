import {
  currentUsagePeriod,
  type TrackUsageInput,
  type UsageEvent,
  type WorkspaceId,
} from '@kodem/contracts';
import { EntitlementsService, SubscriptionService, UsageLimitExceededError } from '@kodem/platform/subscription';
import { UsageService } from './usage.service';

const d = (iso: string) => new Date(iso);

describe('currentUsagePeriod', () => {
  it('rolls forward month by month from the signup day', () => {
    const anchor = d('2026-03-10T08:00:00Z');
    expect(currentUsagePeriod(anchor, d('2026-03-20T00:00:00Z'))).toEqual({
      start: d('2026-03-10T08:00:00Z'),
      end: d('2026-04-10T08:00:00Z'),
    });
    expect(currentUsagePeriod(anchor, d('2026-12-16T12:00:00Z'))).toEqual({
      start: d('2026-12-10T08:00:00Z'),
      end: d('2027-01-10T08:00:00Z'),
    });
    expect(currentUsagePeriod(anchor, d('2026-12-10T07:59:59Z')).start).toEqual(d('2026-11-10T08:00:00Z'));
    expect(currentUsagePeriod(anchor, d('2026-12-10T08:00:00Z')).start).toEqual(d('2026-12-10T08:00:00Z'));
  });

  it('uses the last day of short months for a 31st anchor', () => {
    const anchor = d('2026-01-31T00:00:00Z');
    expect(currentUsagePeriod(anchor, d('2026-02-28T10:00:00Z'))).toEqual({
      start: d('2026-02-28T00:00:00Z'),
      end: d('2026-03-31T00:00:00Z'),
    });
    expect(currentUsagePeriod(anchor, d('2026-04-30T01:00:00Z')).start).toEqual(d('2026-04-30T00:00:00Z'));
  });

  it('crosses years', () => {
    expect(currentUsagePeriod(d('2025-11-05T00:00:00Z'), d('2026-01-04T00:00:00Z')).start).toEqual(
      d('2025-12-05T00:00:00Z'),
    );
  });
});

describe('UsageService limits', () => {
  const ws = 'ws_1' as WorkspaceId;

  function setup(opts: { used: number; limit: number; noticed?: boolean }) {
    const created: TrackUsageInput[] = [];
    const notices: unknown[] = [];
    let since: Date | null = null;
    let noticed = opts.noticed ?? false;
    const usage = new UsageService(
      {
        create: async (input) => {
          created.push(input);
          if (input.metadata?.['limitReached']) noticed = true;
          return { id: 'ue', workspaceId: input.workspaceId, metric: input.metric, quantity: input.quantity ?? 1, createdAt: new Date() } satisfies UsageEvent;
        },
        sumQuantity: async (_w, _m, from) => {
          since = from;
          return opts.used;
        },
        hasLimitNotice: async () => noticed,
      },
      {
        assertLimit: async (_w: WorkspaceId, metric: 'ai_requests', current: number) => {
          if (current >= opts.limit) throw new UsageLimitExceededError(metric, opts.limit, current);
        },
      } as unknown as EntitlementsService,
      {
        getByWorkspace: async () => ({
          id: 'sub_1',
          workspaceId: ws,
          planId: 'free',
          status: 'active',
          currentPeriodStart: d('2025-06-03T00:00:00Z'),
          currentPeriodEnd: d('2025-07-03T00:00:00Z'),
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      } as unknown as SubscriptionService,
      async (input) => {
        notices.push(input);
      },
    );
    return { usage, created, notices, since: () => since };
  }

  it('counts only this month, not since signup', async () => {
    const t = setup({ used: 10, limit: 100 });
    await t.usage.assertAndTrack({ workspaceId: ws, metric: 'ai_requests' });
    const expected = currentUsagePeriod(d('2025-06-03T00:00:00Z')).start;
    expect(t.since()).toEqual(expected);
    expect(t.created).toEqual([{ workspaceId: ws, metric: 'ai_requests', quantity: 1 }]);
  });

  it('tells the owner once per period when the limit is reached, and still refuses', async () => {
    const t = setup({ used: 100, limit: 100 });
    await expect(t.usage.assertAndTrack({ workspaceId: ws, metric: 'ai_requests' })).rejects.toBeInstanceOf(UsageLimitExceededError);
    await expect(t.usage.assertAndTrack({ workspaceId: ws, metric: 'ai_requests' })).rejects.toBeInstanceOf(UsageLimitExceededError);
    expect(t.notices).toHaveLength(1);
    expect(t.notices[0]).toMatchObject({ workspaceId: ws, metric: 'ai_requests', limit: 100 });
    expect(t.created).toEqual([{ workspaceId: ws, metric: 'ai_requests', quantity: 0, metadata: { limitReached: true } }]);
  });

  it('does not notify again when already noticed this period', async () => {
    const t = setup({ used: 100, limit: 100, noticed: true });
    await expect(t.usage.assertAndTrack({ workspaceId: ws, metric: 'ai_requests' })).rejects.toThrow();
    expect(t.notices).toEqual([]);
  });
});
