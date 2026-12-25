import type { ModuleId } from './workspace-setup';
import type { WorkspaceId } from './ids';

/** A plan's id in the price list (see PricingPlan), e.g. 'free', 'starter', 'beta'. */
export type PlanId = string;

export type SubscriptionStatus =
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'trialing'
  | 'incomplete';

export type UsageMetric =
  | 'members'
  | 'events'
  | 'ai_requests'
  | 'workspaces'
  /** Pages a site crawl processed, unchanged ones included. */
  | 'site_pages';

export interface Subscription {
  id: string;
  workspaceId: WorkspaceId;
  planId: PlanId;
  status: SubscriptionStatus;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ResolvedEntitlements {
  planId: PlanId;
  modules: ModuleId[];
  limits: Record<UsageMetric, number | null>;
  capabilities?: string[];
}

/**
 * The monthly usage period that contains `now`, anchored on the day the
 * subscription started (the 31st becomes the month's last day). Usage limits
 * count from `start`; a stored currentPeriodStart is only the anchor.
 */
export function currentUsagePeriod(anchor: Date, now: Date = new Date()): { start: Date; end: Date } {
  const at = (months: number) => {
    const year = anchor.getUTCFullYear();
    const month = anchor.getUTCMonth() + months;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return new Date(
      Date.UTC(
        year,
        month,
        Math.min(anchor.getUTCDate(), lastDay),
        anchor.getUTCHours(),
        anchor.getUTCMinutes(),
        anchor.getUTCSeconds(),
        anchor.getUTCMilliseconds(),
      ),
    );
  };
  if (now.getTime() < anchor.getTime()) return { start: anchor, end: at(1) };
  let months =
    (now.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + (now.getUTCMonth() - anchor.getUTCMonth());
  if (at(months).getTime() > now.getTime()) months -= 1;
  return { start: at(months), end: at(months + 1) };
}
