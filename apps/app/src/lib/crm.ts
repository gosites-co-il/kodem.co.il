import type {
  Contact,
  CreateContactInput,
  CreateLeadInput,
  CreateTaskInput,
  CrmBoard,
  CrmBoardDetail,
  CrmBoardItem,
  CrmBoardPresetDefinition,
  CrmBoardPresetId,
  Lead,
  LeadStatus,
  Task,
  TaskStatus,
  UpdateContactInput,
  UpdateLeadInput,
  UpdateTaskInput,
} from '@kodem/contracts';

export type CrmOverviewResponse = {
  counts: {
    leads: number;
    contacts: number;
    openTasks: number;
    boards: number;
  };
  recentLeads: Lead[];
  recentTasks: Task[];
  recentBoards: CrmBoard[];
};

export const CRM_TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  pending: 'ממתין',
  in_progress: 'בתהליך',
  completed: 'הושלם',
};

export const CRM_PRESET_LABELS: Record<CrmBoardPresetId, string> = {
  sales: 'מכירות',
  help_desk: 'דלפק תמיכה',
  customer_support: 'שירות לקוחות',
  orders: 'הזמנות',
};

export type {
  Contact,
  CreateContactInput,
  CreateLeadInput,
  CreateTaskInput,
  CrmBoard,
  CrmBoardDetail,
  CrmBoardItem,
  CrmBoardPresetDefinition,
  CrmBoardPresetId,
  Lead,
  LeadStatus,
  Task,
  TaskStatus,
  UpdateContactInput,
  UpdateLeadInput,
  UpdateTaskInput,
};

const LEAD_SOURCE_LABELS: Record<string, string> = {
  whatsapp: 'וואטסאפ',
  instagram: 'אינסטגרם',
  facebook_messenger: 'מסנג׳ר',
  telegram: 'טלגרם',
  email: 'אימייל',
  web_chat: 'צ׳אט באתר',
  sms: 'SMS',
  phone: 'טלפון',
  form: 'טופס לידים',
  public_form: 'טופס לידים',
  manual: 'ידני',
  import: 'ייבוא',
};

/** Hebrew label for a lead source; unknown sources are shown as typed. */
export function leadSourceLabel(source: string | undefined | null): string {
  if (!source) return '—';
  return LEAD_SOURCE_LABELS[source] ?? source;
}
