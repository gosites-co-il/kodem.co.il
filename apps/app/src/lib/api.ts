import type {
  AgentActivity,
  AgentSettings,
  AgentMessage,
  AgentTurnResult,
  AdvanceSetupInput,
  AuthResult,
  GuestSetupResult,
  AdminBusinessProfile,
  AdminPricingPlan,
  PricingPlan,
  BillingRecordInput,
  BillingSnapshot,
  BusinessProfile,
  BusinessDetails,
  BusinessKnowledge,
  BusinessRecordView,
  PendingFact,
  BusinessTryResult,
  ChannelCatalogItem,
  ChannelType,
  ConversationDetail,
  ConversationListResult,
  ConfigureChannelInput,
  ConnectionActionResult,
  ConnectionAnalyticsPropertiesResult,
  ConnectionBusinessLocationsResult,
  ConnectionCapability,
  ConnectionCatalogItem,
  ConnectionFacebookPagesResult,
  ConnectionInstagramAccountsResult,
  ConnectionPreviewResult,
  ConnectionSheetsListResult,
  ConnectionWhatsAppPhoneNumbersResult,
  Contact,
  CreateContactInput,
  CreateCrmBoardInput,
  CreateCrmBoardItemInput,
  CreateLeadInput,
  CreateTaskInput,
  CrmBoard,
  CrmBoardDetail,
  CrmBoardItem,
  CrmBoardPresetDefinition,
  CrmSettings,
  EmailMessagesResult,
  EmailSendInput,
  EmailSendResult,
  EntryResolution,
  ImportContactsFromSheetsInput,
  ImportContactsFromSheetsResult,
  Insight,
  MessagingMessagesResult,
  MessagingSendInput,
  MessagingSendResult,
  InvitePublicView,
  Lead,
  LeadStatus,
  LegalAuthMethod,
  LegalConsentSource,
  Member,
  PendingLegalDocument,
  PlanId,
  PublicPricingPlan,
  Recommendation,
  RoleName,
  SetupStateResponse,
  SiteCrawlEvery,
  SiteCrawlMode,
  SiteCrawlView,
  SiteDiscoveryView,
  SitePageDetail,
  SitePagesView,
  SiteSourceView,
  Task,
  TaskStatus,
  UpdateContactInput,
  UpdateCrmBoardInput,
  UpdateCrmBoardItemInput,
  UpdateLeadInput,
  UpdateTaskInput,
  User,
  UserId,
  Workspace,
  WorkspaceChannel,
  WorkspaceInvite,
  AdminCreateUserInput,
  AdminUpdateUserInput,
  AdminUpsertWorkspaceInput,
  AdminUserListItem,
  AdminWorkspaceDetail,
  AdminWorkspaceListItem,
  ContactListQuery,
  ContactListResult,
  CrmImportRequest,
  CrmImportResult,
  LeadListQuery,
  LeadListResult,
} from '@kodem/contracts';

import { API_URL } from './constants';
import { clearToken, getToken, needsTokenRefresh, setToken } from './auth/storage';
import type { CrmOverviewResponse } from './crm';

export interface AgentSettingsView {
  settings: AgentSettings;
  defaultHandoffMessage: string;
  /** False when auto-replies are switched off for the whole system. */
  autoReplyAvailable: boolean;
}

export type ApiError = Error & { status: number; name: 'ApiError' };

export function createApiError(status: number, message: string): ApiError {
  const error = new Error(message) as ApiError;
  error.name = 'ApiError';
  error.status = status;
  return error;
}

/** `?a=1&b=x` from the set values of a list query ('' when none). */
function crmQueryString(query: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

export function isApiError(error: unknown): error is ApiError {
  return (
    error instanceof Error &&
    error.name === 'ApiError' &&
    typeof (error as ApiError).status === 'number'
  );
}

export interface AdminBulkResult {
  succeeded: string[];
  failed: Array<{ id: string; message: string }>;
}

export interface MeResponse {
  user: User;
  workspace: Workspace;
  role: RoleName;
  membership: Member;
  emailVerified?: boolean;
  impersonating?: boolean;
}

export interface WorkspaceListItem {
  workspace: Workspace;
  role: RoleName;
  membership: Member;
  /** Super admin is opening a workspace they are not a member of. */
  platformView?: boolean;
}

export interface MemberListItem extends Member {
  email: string;
  name: string;
}

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_URL}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        });
        if (!res.ok) {
          if (res.status !== 400 && res.status !== 401) {
            throw createApiError(res.status, 'לא ניתן לחדש את החיבור כרגע. נסו שוב.');
          }
          clearToken();
          return null;
        }
        const body = (await res.json()) as AuthResult;
        const token = body.accessToken ?? body.token;
        if (token) setToken(token);
        return token ?? null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  retried = false,
): Promise<T> {
  const token = getToken();
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && !retried && !path.startsWith('/auth/refresh')) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return request<T>(path, options, true);
    }
  }

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      message?: string | string[];
    };
    const rawMessage = Array.isArray(body.message)
      ? body.message.join(', ')
      : body.message;
    const message =
      res.status === 401
        ? 'יש להתחבר מחדש כדי להמשיך.'
        : (rawMessage ??
          (res.status === 500
            ? 'השרת לא זמין. ודאו שה-API פועל (npm run dev:api).'
            : res.statusText));
    throw createApiError(res.status, message);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return res.json() as Promise<T>;
}

async function setupSessionRequest<T>(path: string, options?: RequestInit): Promise<T> {
  if (!needsTokenRefresh(getToken())) return request<T>(path, options);
  if (!(await refreshAccessToken())) {
    throw createApiError(401, 'יש להתחבר מחדש כדי להמשיך.');
  }
  return request<T>(path, options, true);
}

function persistAuthTokens<T extends AuthResult>(result: T): T {
  const token = result.accessToken ?? result.token;
  if (token) setToken(token);
  return result;
}

export const api = {
  register(body: {
    email: string;
    name: string;
    password: string;
    legalConsents: Array<{ document: string; version: string }>;
    intent?:
      | { kind: 'guest_claim'; workspaceId: string; claimSecret: string }
      | { kind: 'invite'; token: string };
  }) {
    return request<AuthResult & { signupIntentApplied?: boolean }>(
      '/auth/register',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ).then(persistAuthTokens);
  },

  login(body: { email: string; password: string }) {
    return request<AuthResult>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then(persistAuthTokens);
  },

  refresh() {
    return refreshAccessToken().catch(() => null);
  },

  logout() {
    return request<{ ok: boolean }>('/auth/logout', { method: 'POST' }).finally(
      () => clearToken(),
    );
  },

  requestPasswordReset(email: string) {
    return request<{ ok: boolean }>('/auth/password-reset/request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  confirmPasswordReset(token: string, password: string) {
    return request<{ ok: boolean }>('/auth/password-reset/confirm', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    });
  },

  verifyEmail(token: string) {
    return request<{ ok: boolean; emailVerified: boolean }>(
      '/auth/verify-email',
      {
        method: 'POST',
        body: JSON.stringify({ token }),
      },
    );
  },

  resendVerifyEmail() {
    return request<{ ok: boolean }>('/auth/verify-email/resend', {
      method: 'POST',
    });
  },

  me() {
    return request<MeResponse>('/auth/me');
  },

  adminListWorkspaces() {
    return request<{ workspaces: AdminWorkspaceListItem[] }>('/admin/workspaces');
  },

  adminCreateWorkspace(body: {
    name: string;
    slug?: string;
    websiteUrl?: string;
    ownerEmail: string;
    status?: AdminUpsertWorkspaceInput['status'];
    onboardingStatus?: AdminUpsertWorkspaceInput['onboardingStatus'];
  }) {
    return request<AdminWorkspaceListItem>('/admin/workspaces', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  adminUpdateWorkspace(id: string, body: AdminUpsertWorkspaceInput) {
    return request<AdminWorkspaceListItem>(`/admin/workspaces/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  adminDeleteWorkspace(id: string) {
    return request<{ ok: boolean }>(`/admin/workspaces/${id}`, {
      method: 'DELETE',
    });
  },

  adminListPricing() {
    return request<{ plans: AdminPricingPlan[] }>('/admin/pricing');
  },

  adminCreatePricingPlan(body: PricingPlan) {
    return request<PricingPlan>('/admin/pricing', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  adminUpdatePricingPlan(id: string, body: PricingPlan) {
    return request<PricingPlan>(`/admin/pricing/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  adminBusinessProfile(id: string) {
    return request<AdminBusinessProfile>(`/admin/workspaces/${id}/profile`);
  },

  adminCreateBillingRecord(id: string, body: BillingRecordInput) {
    return request<AdminBusinessProfile>(`/admin/workspaces/${id}/billing`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  adminUpdateBillingRecord(id: string, recordId: string, body: BillingRecordInput) {
    return request<AdminBusinessProfile>(`/admin/workspaces/${id}/billing/${recordId}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  adminDeleteBillingRecord(id: string, recordId: string) {
    return request<AdminBusinessProfile>(`/admin/workspaces/${id}/billing/${recordId}`, {
      method: 'DELETE',
    });
  },

  adminTransferWorkspaceOwner(id: string, userId: string) {
    return request<AdminWorkspaceListItem>(`/admin/workspaces/${id}/transfer-owner`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  },

  adminSetWorkspacePlan(id: string, planId: PlanId) {
    return request<AdminWorkspaceListItem>(`/admin/workspaces/${id}/plan`, {
      method: 'PATCH',
      body: JSON.stringify({ planId }),
    });
  },

  adminUpdateMemberRole(workspaceId: string, userId: string, role: RoleName) {
    return request<AdminWorkspaceDetail>(
      `/admin/workspaces/${workspaceId}/members/${userId}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      },
    );
  },

  adminBulkWorkspaces(body: {
    action: 'delete' | 'set_status';
    ids: string[];
    status?: AdminUpsertWorkspaceInput['status'];
  }) {
    return request<AdminBulkResult>('/admin/workspaces/bulk', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  adminImpersonateWorkspace(id: string) {
    return request<AuthResult & { impersonating?: boolean }>(
      `/admin/workspaces/${id}/impersonate`,
      { method: 'POST' },
    ).then(persistAuthTokens);
  },

  adminStopImpersonation() {
    return request<AuthResult & { impersonating?: boolean }>(
      '/admin/impersonation/stop',
      { method: 'POST' },
    ).then(persistAuthTokens);
  },

  adminListUsers() {
    return request<{ users: AdminUserListItem[] }>('/admin/users');
  },

  adminCreateUser(body: AdminCreateUserInput) {
    return request<AdminUserListItem>('/admin/users', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  adminUpdateUser(id: string, body: AdminUpdateUserInput) {
    return request<AdminUserListItem>(`/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  adminDeleteUser(id: string) {
    return request<{ ok: boolean }>(`/admin/users/${id}`, {
      method: 'DELETE',
    });
  },

  adminBulkDeleteUsers(ids: string[]) {
    return request<AdminBulkResult>('/admin/users/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  },

  listWorkspaces() {
    return request<{ workspaces: WorkspaceListItem[] }>('/workspace/list');
  },

  switchWorkspace(workspaceId: string) {
    return request<AuthResult & { impersonating?: boolean }>('/workspace/switch', {
      method: 'POST',
      body: JSON.stringify({ workspaceId }),
    }).then(persistAuthTokens);
  },

  createWorkspace(body: { name?: string; websiteUrl?: string } = {}) {
    return request<AuthResult>('/workspace/create', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then(persistAuthTokens);
  },

  listMembers() {
    return request<{ members: MemberListItem[]; invites: WorkspaceInvite[] }>(
      '/workspace/members',
    );
  },

  inviteMember(body: { email: string; role: RoleName }) {
    return request<{ invite: WorkspaceInvite }>('/workspace/members/invite', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  resendInvite(inviteId: string) {
    return request<{ invite: WorkspaceInvite }>(
      `/workspace/members/invites/${inviteId}/resend`,
      { method: 'POST' },
    );
  },

  deleteInvite(inviteId: string) {
    return request<{ ok: boolean }>(`/workspace/members/invites/${inviteId}`, {
      method: 'DELETE',
    });
  },

  changeMemberRole(userId: UserId | string, role: RoleName) {
    return request<{ member: Member }>(`/workspace/members/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  },

  removeMember(userId: UserId | string) {
    return request<{ ok: boolean }>(`/workspace/members/${userId}`, {
      method: 'DELETE',
    });
  },

  leaveWorkspace() {
    return request<{ ok: boolean }>('/workspace/members/leave', {
      method: 'POST',
    });
  },

  deactivateWorkspace() {
    return request<{ ok: boolean }>('/workspace/members/deactivate', {
      method: 'POST',
    });
  },

  deleteWorkspace(workspaceId: string) {
    return request<{ ok: boolean }>('/workspace/members/delete', {
      method: 'POST',
      body: JSON.stringify({ workspaceId }),
    });
  },

  transferOwnership(toUserId: UserId | string) {
    return request<{ ok: boolean }>('/workspace/members/transfer', {
      method: 'POST',
      body: JSON.stringify({ toUserId }),
    });
  },

  getInvite(token: string) {
    return request<InvitePublicView>(`/invites/${encodeURIComponent(token)}`);
  },

  acceptInvite(token: string) {
    return request<{ member: Member }>(
      `/invites/${encodeURIComponent(token)}/accept`,
      { method: 'POST' },
    );
  },

  getBilling() {
    return request<BillingSnapshot>('/billing');
  },

  getBillingPlans() {
    return request<{ plans: PublicPricingPlan[] }>('/billing/plans');
  },

  upgradeIntent(planId: PlanId) {
    return request<{ configured: boolean; message: string; planId: PlanId }>(
      '/billing/upgrade-intent',
      {
        method: 'POST',
        body: JSON.stringify({ planId }),
      },
    );
  },

  resolveEntry(workspaceSelected?: boolean) {
    const query = workspaceSelected ? '?workspaceSelected=true' : '';
    return request<EntryResolution>(`/entry/resolve${query}`);
  },

  getSetup() {
    return setupSessionRequest<SetupStateResponse>('/workspace/setup');
  },

  createGuestSetup(input: { websiteUrl: string } | { businessName: string }) {
    return request<GuestSetupResult>('/workspace/setup/guest', {
      method: 'POST',
      body: JSON.stringify(input),
    }).then(persistAuthTokens);
  },

  searchBusiness(businessName: string, hint?: string) {
    return setupSessionRequest<SetupStateResponse>('/workspace/setup/search', {
      method: 'POST',
      body: JSON.stringify(
        hint?.trim() ? { businessName, hint } : { businessName },
      ),
    });
  },

  selectBusinessCandidate(candidateId: string) {
    return setupSessionRequest<SetupStateResponse>('/workspace/setup/search/select', {
      method: 'POST',
      body: JSON.stringify({ candidateId }),
    });
  },

  getGuestClaimSecret() {
    return request<{ workspaceId: string; claimSecret: string }>(
      '/workspace/setup/guest/claim-secret',
    );
  },

  claimGuestSetup(body: { workspaceId: string; claimSecret: string }) {
    return request<AuthResult>('/workspace/setup/guest/claim', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then(persistAuthTokens);
  },

  checkSetupSlug(slug: string) {
    const query = new URLSearchParams({ slug });
    return request<{
      slug: string;
      hostname: string;
      available: boolean;
      reason?: string;
      dnsChecked: boolean;
    }>(`/workspace/setup/slug-availability?${query.toString()}`);
  },

  suggestSetupIdentity() {
    return request<{
      source: 'corporate_email' | 'none';
      domain?: string;
      slug?: string;
      websiteUrl?: string;
      businessName?: string;
      discoveryStarted?: boolean;
    }>('/workspace/setup/identity-suggest');
  },

  saveSetupIdentity(body: {
    businessName: string;
    workspaceName: string;
    slug: string;
    websiteUrl?: string;
  }) {
    return request<SetupStateResponse>('/workspace/setup/identity', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  advanceSetupStep(body: AdvanceSetupInput) {
    return request<SetupStateResponse>('/workspace/setup/step', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  getBusinessRecord() {
    return request<BusinessRecordView>('/workspace/business');
  },

  saveBusinessRecord(body: { revision?: string; details?: BusinessDetails; knowledge?: BusinessKnowledge; approve?: PendingFact[] }) {
    return request<BusinessRecordView>('/workspace/business', {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  refreshBusinessRecord() {
    return request<BusinessRecordView>('/workspace/business/refresh', {
      method: 'POST',
    });
  },

  getBusinessAiStatus() {
    return request<{
      provider: string;
      model: string | null;
      configured: boolean;
      models: string[];
    }>('/workspace/business/ai');
  },

  tryBusinessWebsite(websiteUrl: string, model?: string) {
    return request<BusinessTryResult>(
      '/workspace/business/try',
      {
        method: 'POST',
        body: JSON.stringify({ websiteUrl, model }),
      },
    );
  },

  discoverWebsite(websiteUrl: string) {
    return request<SetupStateResponse>('/workspace/setup/discover', {
      method: 'POST',
      body: JSON.stringify({ websiteUrl }),
    });
  },

  restartDiscovery() {
    return request<SetupStateResponse>('/workspace/setup/step', {
      method: 'POST',
      body: JSON.stringify({
        step: 'business_discovery',
        action: 'restart_discovery',
      }),
    });
  },

  startOverSetup() {
    return request<SetupStateResponse>('/workspace/setup/step', {
      method: 'POST',
      body: JSON.stringify({
        step: 'welcome',
        action: 'start_over',
      }),
    });
  },

  goBackSetup(step: string) {
    return request<SetupStateResponse>('/workspace/setup/step', {
      method: 'POST',
      body: JSON.stringify({
        step,
        action: 'go_back',
      }),
    });
  },

  runSetupPreparation() {
    return request<SetupStateResponse>('/workspace/setup/prepare', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  completeSetup() {
    return request<SetupStateResponse>('/workspace/setup/complete', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  tryAgent(message: string, history: AgentMessage[]) {
    return request<AgentTurnResult>('/workspace/agent/try', {
      method: 'POST',
      body: JSON.stringify({ message, history }),
    });
  },

  getWorkspaceOverview() {
    return request<{
      workspace: Workspace;
      profile: BusinessProfile | null;
      insights: Insight[];
      recommendations: Recommendation[];
      primaryRecommendation: Recommendation | undefined;
      discoveryProgress: {
        website: boolean;
        profile: boolean;
        insights: boolean;
        recommendations: boolean;
      };
    }>('/workspace/overview');
  },

  getCrmOverview() {
    return request<CrmOverviewResponse>('/crm/overview');
  },

  getAgentActivity() {
    return request<{ enabled: boolean; activity: AgentActivity }>('/workspace/agent/activity');
  },

  getAgentSettings() {
    return request<AgentSettingsView>('/workspace/agent/settings');
  },

  saveAgentSettings(body: Partial<AgentSettings>) {
    return request<AgentSettingsView>('/workspace/agent/settings', {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  setConversationAgent(id: string, status: 'active' | 'off') {
    return request<{ conversation: ConversationDetail }>(
      `/conversations/${encodeURIComponent(id)}/agent`,
      { method: 'POST', body: JSON.stringify({ status }) },
    );
  },

  getCrmSettings() {
    return request<CrmSettings>('/crm/settings');
  },

  /** `moveLeads`: removed stage id -> stage its leads move to. */
  saveCrmSettings(body: CrmSettings, moveLeads?: Record<string, string>) {
    return request<CrmSettings>('/crm/settings', {
      method: 'PUT',
      body: JSON.stringify(moveLeads ? { ...body, moveLeads } : body),
    });
  },

  importCrmRows(body: CrmImportRequest) {
    return request<CrmImportResult>('/crm/import', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  getCrmLeadStageCounts() {
    return request<{ counts: Record<string, number> }>('/crm/leads/stage-counts');
  },

  listCrmLeads(query: LeadListQuery = {}) {
    return request<LeadListResult>(`/crm/leads${crmQueryString(query)}`);
  },

  getCrmLead(id: string) {
    return request<{ lead: Lead }>(`/crm/leads/${id}`);
  },

  createCrmLead(body: CreateLeadInput) {
    return request<{ lead: Lead }>('/crm/leads', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  updateCrmLead(id: string, body: UpdateLeadInput) {
    return request<{ lead: Lead }>(`/crm/leads/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  assignCrmLead(id: string, assigneeId: string | null) {
    return request<{ lead: Lead }>(`/crm/leads/${id}/assignee`, {
      method: 'PATCH',
      body: JSON.stringify({ assigneeId }),
    });
  },

  changeCrmLeadStatus(id: string, status: LeadStatus) {
    return request<{ lead: Lead }>(`/crm/leads/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },

  convertCrmLead(
    id: string,
    body: { name?: string; email?: string; phone?: string; notes?: string } = {},
  ) {
    return request<{ lead: Lead; contactId: string }>(
      `/crm/leads/${id}/convert`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  },

  deleteCrmLead(id: string) {
    return request<void>(`/crm/leads/${id}`, { method: 'DELETE' });
  },

  listCrmContacts(query: ContactListQuery = {}) {
    return request<ContactListResult>(`/crm/contacts${crmQueryString(query)}`);
  },

  getCrmContact(id: string) {
    return request<{ contact: Contact }>(`/crm/contacts/${id}`);
  },

  createCrmContact(body: CreateContactInput) {
    return request<{ contact: Contact }>('/crm/contacts', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  updateCrmContact(id: string, body: UpdateContactInput) {
    return request<{ contact: Contact }>(`/crm/contacts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  deleteCrmContact(id: string) {
    return request<void>(`/crm/contacts/${id}`, { method: 'DELETE' });
  },

  listCrmTasks(filters?: {
    leadId?: string;
    contactId?: string;
    status?: TaskStatus;
  }) {
    const params = new URLSearchParams();
    if (filters?.leadId) params.set('leadId', filters.leadId);
    if (filters?.contactId) params.set('contactId', filters.contactId);
    if (filters?.status) params.set('status', filters.status);
    const query = params.toString();
    return request<{ tasks: Task[] }>(
      `/crm/tasks${query ? `?${query}` : ''}`,
    );
  },

  getCrmTask(id: string) {
    return request<{ task: Task }>(`/crm/tasks/${id}`);
  },

  createCrmTask(body: CreateTaskInput) {
    return request<{ task: Task }>('/crm/tasks', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  updateCrmTask(id: string, body: UpdateTaskInput) {
    return request<{ task: Task }>(`/crm/tasks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  completeCrmTask(id: string) {
    return request<{ task: Task }>(`/crm/tasks/${id}/complete`, {
      method: 'POST',
    });
  },

  deleteCrmTask(id: string) {
    return request<void>(`/crm/tasks/${id}`, { method: 'DELETE' });
  },

  listCrmPresets() {
    return request<{ presets: CrmBoardPresetDefinition[] }>('/crm/presets');
  },

  listCrmBoards() {
    return request<{ boards: CrmBoard[] }>('/crm/boards');
  },

  getCrmBoard(boardId: string) {
    return request<{ board: CrmBoardDetail }>(`/crm/boards/${boardId}`);
  },

  createCrmBoard(body: CreateCrmBoardInput) {
    return request<{ board: CrmBoardDetail }>('/crm/boards', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  updateCrmBoard(boardId: string, body: UpdateCrmBoardInput) {
    return request<{ board: CrmBoard }>(`/crm/boards/${boardId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  deleteCrmBoard(boardId: string) {
    return request<void>(`/crm/boards/${boardId}`, { method: 'DELETE' });
  },

  createCrmBoardItem(boardId: string, body: CreateCrmBoardItemInput) {
    return request<{ item: CrmBoardItem }>(`/crm/boards/${boardId}/items`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  updateCrmBoardItem(
    boardId: string,
    itemId: string,
    body: UpdateCrmBoardItemInput,
  ) {
    return request<{ item: CrmBoardItem }>(
      `/crm/boards/${boardId}/items/${itemId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      },
    );
  },

  deleteCrmBoardItem(boardId: string, itemId: string) {
    return request<void>(`/crm/boards/${boardId}/items/${itemId}`, {
      method: 'DELETE',
    });
  },

  listConnectionsCatalog() {
    return request<{ catalog: ConnectionCatalogItem[] }>('/connections');
  },

  connectTelegram(botToken: string) {
    return request<ConnectionActionResult>('/channels/telegram/connect', {
      method: 'POST',
      body: JSON.stringify({ botToken }),
    });
  },

  connectIntegration(
    integrationId: string,
    body?: {
      capabilities?: ConnectionCapability[];
      accessMode?: 'full' | 'readonly';
    },
  ) {
    return request<ConnectionActionResult>(
      `/connections/${integrationId}/connect`,
      {
        method: 'POST',
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
    );
  },

  disconnectConnection(id: string) {
    return request<ConnectionActionResult>(`/connections/${id}`, {
      method: 'DELETE',
    });
  },

  bindConnectionResource(
    id: string,
    body: {
      spreadsheetUrl?: string;
      spreadsheetId?: string;
      propertyId?: string;
      locationName?: string;
      pageId?: string;
      igUserId?: string;
      phoneNumberId?: string;
      wabaId?: string;
    },
  ) {
    return request<ConnectionActionResult>(`/connections/${id}/resource`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  listConnectionSheets(id: string) {
    return request<ConnectionSheetsListResult | ConnectionActionResult>(
      `/connections/${id}/sheets`,
    );
  },

  listConnectionAnalyticsProperties(id: string) {
    return request<ConnectionAnalyticsPropertiesResult | ConnectionActionResult>(
      `/connections/${id}/analytics/properties`,
    );
  },

  listConnectionBusinessLocations(id: string) {
    return request<ConnectionBusinessLocationsResult | ConnectionActionResult>(
      `/connections/${id}/business/locations`,
    );
  },

  listConnectionFacebookPages(id: string) {
    return request<ConnectionFacebookPagesResult | ConnectionActionResult>(
      `/connections/${id}/facebook/pages`,
    );
  },

  listConnectionInstagramAccounts(id: string) {
    return request<ConnectionInstagramAccountsResult | ConnectionActionResult>(
      `/connections/${id}/instagram/accounts`,
    );
  },

  listConnectionWhatsAppPhoneNumbers(id: string) {
    return request<
      ConnectionWhatsAppPhoneNumbersResult | ConnectionActionResult
    >(`/connections/${id}/whatsapp/phone-numbers`);
  },

  getWhatsAppEmbeddedSignupConfig() {
    return request<import('@kodem/contracts').WhatsAppEmbeddedSignupConfig>(
      '/connections/whatsapp/embedded-signup/config',
    );
  },

  completeWhatsAppEmbeddedSignup(
    body: import('@kodem/contracts').WhatsAppEmbeddedSignupCompleteInput,
  ) {
    return request<ConnectionActionResult>(
      '/connections/whatsapp/embedded-signup/complete',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  },

  previewConnectionSheet(
    id: string,
    params?: { sheet?: string; range?: string },
  ) {
    const q = new URLSearchParams();
    if (params?.sheet) q.set('sheet', params.sheet);
    if (params?.range) q.set('range', params.range);
    const qs = q.toString();
    return request<ConnectionPreviewResult | ConnectionActionResult>(
      `/connections/${id}/preview${qs ? `?${qs}` : ''}`,
    );
  },

  importContactsFromSheets(id: string, body: ImportContactsFromSheetsInput) {
    return request<ImportContactsFromSheetsResult>(
      `/connections/${id}/import/contacts`,
      { method: 'POST', body: JSON.stringify(body) },
    );
  },

  testConnection(id: string) {
    return request<ConnectionActionResult>(`/connections/${id}/test`, {
      method: 'POST',
    });
  },

  setConnectionActive(id: string, active: boolean) {
    return request<ConnectionActionResult>(`/connections/${id}/active`, {
      method: 'POST',
      body: JSON.stringify({ active }),
    });
  },

  listChannelsCatalog() {
    return request<{ catalog: ChannelCatalogItem[] }>('/channels');
  },

  configureChannel(type: string, body: ConfigureChannelInput) {
    return request<{ channel: WorkspaceChannel }>(
      `/channels/${type}/configure`,
      { method: 'POST', body: JSON.stringify(body) },
    );
  },

  disconnectChannel(type: string) {
    return request<{ ok: boolean }>(`/channels/${type}`, { method: 'DELETE' });
  },

  stubEmailSend(body: { to?: string; subject?: string; body?: string }) {
    return this.sendEmail({
      to: body.to ?? '',
      subject: body.subject,
      body: body.body,
    });
  },

  stubEmailMessages() {
    return this.listEmailMessages();
  },

  sendEmail(body: EmailSendInput) {
    return request<EmailSendResult>('/channels/email/send', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  listEmailMessages(maxResults?: number) {
    const q =
      maxResults != null
        ? `?maxResults=${encodeURIComponent(String(maxResults))}`
        : '';
    return request<EmailMessagesResult>(`/channels/email/messages${q}`);
  },

  sendMessaging(
    type: 'whatsapp' | 'instagram' | 'facebook_messenger',
    body: MessagingSendInput,
  ) {
    const path =
      type === 'facebook_messenger'
        ? '/channels/facebook-messenger/send'
        : `/channels/${type}/send`;
    return request<MessagingSendResult>(path, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  listMessaging(
    type: 'whatsapp' | 'instagram' | 'facebook_messenger',
    maxResults?: number,
  ) {
    const base =
      type === 'facebook_messenger'
        ? '/channels/facebook-messenger/messages'
        : `/channels/${type}/messages`;
    const q =
      maxResults != null
        ? `?maxResults=${encodeURIComponent(String(maxResults))}`
        : '';
    return request<MessagingMessagesResult>(`${base}${q}`);
  },

  listConversations(query?: {
    channel?: ChannelType;
    unread?: boolean;
    q?: string;
    contactId?: string;
  }) {
    const params = new URLSearchParams();
    if (query?.channel) params.set('channel', query.channel);
    if (query?.unread) params.set('unread', '1');
    if (query?.q) params.set('q', query.q);
    if (query?.contactId) params.set('contactId', query.contactId);
    const qs = params.toString();
    return request<ConversationListResult>(
      `/conversations${qs ? `?${qs}` : ''}`,
    );
  },

  getConversation(id: string) {
    return request<{ conversation: ConversationDetail }>(
      `/conversations/${id}`,
    );
  },

  markConversationRead(id: string) {
    return request<{ conversation: ConversationDetail }>(
      `/conversations/${id}/read`,
      { method: 'POST' },
    );
  },

  replyConversation(id: string, body: string) {
    return request<{ conversation: ConversationDetail }>(
      `/conversations/${id}/reply`,
      { method: 'POST', body: JSON.stringify({ body }) },
    );
  },

  syncConversationEmail() {
    return request<{ imported: number; skipped: number }>(
      '/conversations/email/sync',
      { method: 'POST' },
    );
  },

  submitConversationIntake(body: {
    slug: string;
    name: string;
    email: string;
    message: string;
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
  }) {
    return request<{ ok: true; conversationId: string }>(
      '/conversations/intake',
      { method: 'POST', body: JSON.stringify(body) },
    );
  },

  getSitePages() {
    return request<SitePagesView>('/workspace/site-crawl/pages');
  },

  getSitePage(id: string) {
    return request<{ page: SitePageDetail }>(`/workspace/site-crawl/pages/${id}`);
  },

  deleteSitePage(id: string) {
    return request<void>(`/workspace/site-crawl/pages/${id}`, { method: 'DELETE' });
  },

  discoverSitePages(websiteUrl: string) {
    return request<SiteDiscoveryView>('/workspace/site-crawl/discover', {
      method: 'POST',
      body: JSON.stringify({ websiteUrl }),
    });
  },

  addSiteSource(body: { url: string; rightsConfirmed: boolean }) {
    return request<{ source: SiteSourceView }>('/workspace/site-crawl/sources', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  deleteSiteSource(sourceId: string) {
    return request<void>(`/workspace/site-crawl/sources/${sourceId}`, { method: 'DELETE' });
  },

  setSiteSchedule(sourceId: string, every: SiteCrawlEvery) {
    return request<{ source: SiteSourceView }>(`/workspace/site-crawl/sources/${sourceId}/schedule`, {
      method: 'PUT',
      body: JSON.stringify({ every }),
    });
  },

  startSiteCrawl(body: { sourceId: string; urls: string[]; mode: SiteCrawlMode; idempotencyKey: string }) {
    return request<{ crawl: SiteCrawlView }>('/workspace/site-crawl', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  getSiteCrawl(id: string) {
    return request<{ crawl: SiteCrawlView }>(`/workspace/site-crawl/${id}`);
  },

  cancelSiteCrawl(id: string) {
    return request<{ crawl: SiteCrawlView }>(`/workspace/site-crawl/${id}/cancel`, { method: 'POST' });
  },

  publishSiteCrawl(id: string) {
    return request<{ crawl: SiteCrawlView }>(`/workspace/site-crawl/${id}/publish`, { method: 'POST' });
  },

  getLegalStatus() {
    return request<{ pending: PendingLegalDocument[] }>('/legal/status');
  },

  acceptLegalConsent(body: {
    consents: Array<{ document: string; version: string }>;
    source?: LegalConsentSource;
    authMethod?: LegalAuthMethod;
  }) {
    return request<{
      ok: true;
      status: { pending: PendingLegalDocument[] };
    }>('/legal/consent', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
};

export function getOAuthUrl(provider: 'google' | 'github' | 'facebook') {
  return `${API_URL}/auth/${provider}`;
}
