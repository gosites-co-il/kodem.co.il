import type { OnboardingStatus } from './onboarding';
import type { AuditAction } from './audit';
import type { BillingRecord } from './billing-record';
import type { ChannelStatus, ChannelType } from './channels';
import type { ConnectionStatus } from './connections';
import type { UserId, WorkspaceId } from './ids';
import type { InviteStatus } from './invite';
import type { RoleName } from './role';
import type { PlanId, SubscriptionStatus, UsageMetric } from './subscription';
import type { PlatformRole } from './user';
import type { Workspace, WorkspaceStatus } from './workspace';
import type { ModuleId } from './workspace-setup';

/** Slug of the operator home workspace. It cannot be deleted from the admin UI. */
export const PLATFORM_WORKSPACE_SLUG = 'kodem-platform';

export interface AdminWorkspaceListItem {
  workspace: Workspace;
  owner: { id: UserId; email: string; name: string };
  memberCount: number;
  protected: boolean;
  planId: PlanId;
}

export interface AdminWorkspaceMember {
  userId: UserId;
  name: string;
  email: string;
  role: RoleName;
}

export interface AdminWorkspaceInvite {
  id: string;
  email: string;
  role: RoleName;
  status: InviteStatus;
}

export interface AdminWorkspaceDetail extends AdminWorkspaceListItem {
  members: AdminWorkspaceMember[];
  invites: AdminWorkspaceInvite[];
}

/** Days covered by the recent-activity numbers on the business profile. */
export const ADMIN_PROFILE_DAYS = 30;

/**
 * Everything the platform team sees about one customer business. Counts and
 * settings only: never message text, contact details or credentials.
 */
export interface AdminBusinessProfile extends AdminWorkspaceDetail {
  /** The approved or draft profile; null before setup created one. */
  business: AdminBusinessDetails | null;
  customer: {
    id: UserId;
    name: string;
    email: string;
    emailVerified: boolean;
    createdAt: string;
    /** Last time a session was opened or renewed. */
    lastSeenAt: string | null;
  };
  /** Every workspace the same customer owns, this one included. */
  ownedWorkspaces: AdminOwnedWorkspace[];
  subscription: {
    status: SubscriptionStatus;
    since: string | null;
    /** List price in agorot. */
    priceMonthly: number;
    vatIncluded: boolean;
    periodStart: string;
    periodEnd: string;
    usage: { metric: UsageMetric; used: number; limit: number | null }[];
    modules: ModuleId[];
  };
  billing: { records: BillingRecord[]; paidTotal: number; openTotal: number };
  stats: AdminBusinessStats;
  connections: {
    id: string;
    integrationId: string;
    status: ConnectionStatus;
    accountName: string | null;
    connectedAt: string;
  }[];
  channels: { type: ChannelType; status: ChannelStatus }[];
  agent: { enabled: boolean; triedAt: string | null };
  activity: { id: string; action: AuditAction; actorName: string | null; createdAt: string }[];
}

export interface AdminBusinessDetails {
  legalName: string | null;
  description: string | null;
  industry: string | null;
  website: string | null;
  emails: string[];
  phones: string[];
  addresses: string[];
  socialProfiles: string[];
  services: string[];
  /** When the owner approved the business report. */
  approvedAt: string | null;
  updatedAt: string;
}

export interface AdminOwnedWorkspace {
  id: WorkspaceId;
  name: string;
  slug: string;
  status: WorkspaceStatus;
  planId: PlanId;
  memberCount: number;
  conversationCount: number;
  leadCount: number;
  createdAt: string;
}

export interface AdminBusinessStats {
  contacts: number;
  leads: number;
  leadsRecent: number;
  conversations: number;
  conversationsRecent: number;
  /** Conversations a person still has to answer after the agent handed over. */
  openHandoffs: number;
  outboundRecent: number;
  /** Part of outboundRecent that the agent wrote. */
  agentRepliesRecent: number;
  lastMessageAt: string | null;
  failedEventsRecent: number;
  failedNotificationsRecent: number;
  /** Customer messages per day, oldest first, days in Israel time. */
  dailyInbound: { date: string; count: number }[];
}

export interface AdminUserListItem {
  id: UserId;
  email: string;
  name: string;
  platformRole: PlatformRole | null;
  emailVerified: boolean;
  createdAt: string;
  membershipCount: number;
  ownedWorkspaceCount: number;
}

export interface AdminUpsertWorkspaceInput {
  name?: string;
  slug?: string;
  websiteUrl?: string | null;
  industry?: string | null;
  businessSize?: string | null;
  status?: WorkspaceStatus;
  onboardingStatus?: OnboardingStatus;
  ownerEmail?: string;
}

export interface AdminCreateUserInput {
  email: string;
  name: string;
  password: string;
  platformRole?: PlatformRole | null;
}

export interface AdminUpdateUserInput {
  email?: string;
  name?: string;
  password?: string;
  platformRole?: PlatformRole | null;
  emailVerified?: boolean;
}
