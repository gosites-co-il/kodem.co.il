import { Auditable } from './types';
import { WorkspaceId } from './ids';

/**
 * A lead's stage: the id of a CrmStage in the workspace's CRM settings.
 * Leads created before stages were configurable hold one of
 * LEGACY_LEAD_STATUSES; resolveLeadStage maps those onto the stages.
 */
export type LeadStatus = string;

/** Statuses written before custom stages; still written as "new" by intake. */
export const LEGACY_LEAD_STATUSES = ['new', 'contacted', 'qualified', 'lost'] as const;

export const TASK_STATUSES = ['pending', 'in_progress', 'completed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['low', 'medium', 'high'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export interface Lead extends Auditable {
  id: string;
  workspaceId: WorkspaceId;
  name: string;
  email?: string;
  phone?: string;
  source?: string;
  status: LeadStatus;
  notes?: string;
  contactId?: string;
  /** User id of the team member responsible for the lead. */
  assigneeId?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
}

export interface Contact extends Auditable {
  id: string;
  workspaceId: WorkspaceId;
  name: string;
  email?: string;
  phone?: string;
  notes?: string;
  companyId?: string;
}

export interface Customer extends Auditable {
  id: string;
  workspaceId: WorkspaceId;
  contactId: string;
  lifetimeValue?: number;
}

export interface Company extends Auditable {
  id: string;
  workspaceId: WorkspaceId;
  name: string;
  domain?: string;
}

export interface Task extends Auditable {
  id: string;
  workspaceId: WorkspaceId;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  leadId?: string;
  contactId?: string;
  dueAt?: Date;
}

export interface Activity extends Auditable {
  id: string;
  workspaceId: WorkspaceId;
  type: string;
  summary: string;
  metadata?: Record<string, unknown>;
}

export interface CreateLeadInput {
  name: string;
  email?: string;
  phone?: string;
  source?: string;
  notes?: string;
  status?: LeadStatus;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
}

export interface UpdateLeadInput {
  name?: string;
  email?: string;
  phone?: string;
  source?: string;
  notes?: string;
  status?: LeadStatus;
}

export interface ConvertLeadInput {
  name?: string;
  email?: string;
  phone?: string;
  notes?: string;
}

export interface CreateContactInput {
  name: string;
  email?: string;
  phone?: string;
  notes?: string;
}

export interface UpdateContactInput {
  name?: string;
  email?: string;
  phone?: string;
  notes?: string;
}

export interface CreateTaskInput {
  title: string;
  description?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  leadId?: string;
  contactId?: string;
  dueAt?: string | Date;
}

export interface UpdateTaskInput {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  leadId?: string | null;
  contactId?: string | null;
  dueAt?: string | Date | null;
}

export type { Lead as CrmLead };
export type { Contact as CrmContact };

export type CrmCustomFieldType = 'text' | 'number';

export interface CrmStage {
  id: string;
  label: string;
  color: string;
  position: number;
}

export interface CrmContactGroup {
  id: string;
  name: string;
  color: string;
}

export interface CrmCustomField {
  id: string;
  name: string;
  type: CrmCustomFieldType;
  /** Visible to the AI agent only. */
  aiOnly: boolean;
  active: boolean;
}

export interface CrmSettings {
  stages: CrmStage[];
  groups: CrmContactGroup[];
  fields: CrmCustomField[];
}

/** Stages a workspace gets until it edits them in Settings > CRM. */
export const DEFAULT_CRM_STAGES: readonly CrmStage[] = [
  { id: 'stage_new', label: 'ליד חדש', color: '#A855F7', position: 0 },
  { id: 'stage_progress', label: 'בתהליך', color: '#F97316', position: 1 },
  { id: 'stage_customer', label: 'לקוח משלם', color: '#22C55E', position: 2 },
  { id: 'stage_irrelevant', label: 'לא רלוונטי', color: '#64748B', position: 3 },
];

/** Where each legacy status lands when the default stage still exists. */
const LEGACY_STAGE_OF: Record<string, string> = {
  contacted: 'stage_progress',
  qualified: 'stage_progress',
  lost: 'stage_irrelevant',
};

/** The workspace's stages in order, or the defaults when none are saved. */
export function crmStagesOrDefault(stages: readonly CrmStage[] | null | undefined): CrmStage[] {
  const list = stages?.length ? stages : DEFAULT_CRM_STAGES;
  return [...list].sort((a, b) => a.position - b.position);
}

/**
 * The stage a lead is in. An exact stage id wins; a legacy status maps to its
 * default stage when that still exists; anything else (including "new") is
 * the first stage.
 */
export function resolveLeadStage(status: string | null | undefined, stages: readonly CrmStage[]): CrmStage {
  const ordered = crmStagesOrDefault(stages);
  const exact = ordered.find((stage) => stage.id === status);
  if (exact) return exact;
  const legacy = status ? LEGACY_STAGE_OF[status] : undefined;
  return ordered.find((stage) => stage.id === legacy) ?? ordered[0];
}

/** Every stored status value that resolves to this stage (for queries and moves). */
export function leadStatusesForStage(stageId: string, stages: readonly CrmStage[]): string[] {
  const values = [stageId, ...LEGACY_LEAD_STATUSES];
  return values.filter((value, index) => values.indexOf(value) === index && resolveLeadStage(value, stages).id === stageId);
}

export const CRM_LIST_PAGE_SIZE = 50;
export const CRM_LIST_MAX_PAGE_SIZE = 200;

/** Lead list filters. `assignee`: a user id, "me" or "none". */
export interface LeadListQuery {
  q?: string;
  stage?: string;
  source?: string;
  assignee?: string;
  sort?: 'created' | 'updated';
  page?: number;
  limit?: number;
}

export interface LeadListResult {
  leads: Lead[];
  total: number;
  page: number;
  pageSize: number;
  /** Every source the workspace's leads came from, for the filter. */
  sources: string[];
}

export interface ContactListQuery {
  q?: string;
  page?: number;
  limit?: number;
}

export interface ContactListResult {
  contacts: Contact[];
  total: number;
  page: number;
  pageSize: number;
}

/** Page and page size from untrusted input, within limits. */
export function crmPage(page: unknown, limit: unknown): { page: number; pageSize: number } {
  const p = Math.floor(Number(page));
  const l = Math.floor(Number(limit));
  return {
    page: Number.isFinite(p) && p >= 1 ? p : 1,
    pageSize: Number.isFinite(l) && l >= 1 ? Math.min(l, CRM_LIST_MAX_PAGE_SIZE) : CRM_LIST_PAGE_SIZE,
  };
}

/** Leads per stage id, in stage order; every stage present, legacy statuses resolved. */
export function groupLeadsByStage<T extends { status: string }>(
  leads: readonly T[],
  stages: readonly CrmStage[],
): Map<string, T[]> {
  const ordered = crmStagesOrDefault(stages);
  const groups = new Map<string, T[]>(ordered.map((stage) => [stage.id, []]));
  for (const lead of leads) {
    groups.get(resolveLeadStage(lead.status, ordered).id)?.push(lead);
  }
  return groups;
}
