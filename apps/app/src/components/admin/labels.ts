import {
  DEFAULT_PRICING_PLANS,
  SystemRole,
  type AuditAction,
  type BillingDocumentType,
  type BillingPaymentMethod,
  type BillingRecordStatus,
  type ChannelStatus,
  type ConnectionStatus,
  type ModuleId,
  type OnboardingStatus,
  type RoleName,
  type SubscriptionStatus,
  type WorkspaceStatus,
} from '@kodem/contracts';
import type { StatusVariant } from '@kodem/design-system/components/ui/status';

/** Plans an admin can assign (Beta included; it is never sold). */
export const PLAN_OPTIONS = DEFAULT_PRICING_PLANS.filter((plan) => plan.active)
  .sort((a, b) => a.position - b.position)
  .map((plan) => ({ value: plan.id, label: plan.name }));

type StatusLabel = { label: string; status: StatusVariant };

export const WORKSPACE_STATUS: Record<WorkspaceStatus, StatusLabel> = {
  active: { label: 'פעיל', status: 'online' },
  suspended: { label: 'מושעה', status: 'error' },
  onboarding: { label: 'בהקמה', status: 'maintenance' },
  deactivated: { label: 'מושבת', status: 'offline' },
};

export const ONBOARDING_LABELS: Record<OnboardingStatus, string> = {
  NOT_STARTED: 'ההקמה לא התחילה',
  IN_PROGRESS: 'ההקמה בתהליך',
  COMPLETED: 'ההקמה הושלמה',
};

export const SUBSCRIPTION_STATUS: Record<SubscriptionStatus, StatusLabel> = {
  active: { label: 'פעיל', status: 'online' },
  trialing: { label: 'ניסיון', status: 'maintenance' },
  past_due: { label: 'בפיגור', status: 'degraded' },
  incomplete: { label: 'לא הושלם', status: 'degraded' },
  canceled: { label: 'בוטל', status: 'offline' },
};

export const CONNECTION_STATUS: Record<ConnectionStatus | ChannelStatus, StatusLabel> = {
  connected: { label: 'מחובר', status: 'online' },
  disconnected: { label: 'מנותק', status: 'offline' },
  inactive: { label: 'לא פעיל', status: 'offline' },
  not_configured: { label: 'לא הוגדר', status: 'offline' },
  expired: { label: 'פג תוקף', status: 'degraded' },
  error: { label: 'שגיאה', status: 'error' },
};

export const RECORD_STATUS: Record<BillingRecordStatus, StatusLabel> = {
  open: { label: 'פתוח', status: 'degraded' },
  paid: { label: 'שולם', status: 'online' },
  refunded: { label: 'הוחזר', status: 'offline' },
  canceled: { label: 'בוטל', status: 'offline' },
};

export const DOCUMENT_LABELS: Record<BillingDocumentType, string> = {
  invoice: 'חשבונית מס',
  receipt: 'קבלה',
  invoice_receipt: 'חשבונית מס/קבלה',
  credit_note: 'חשבונית זיכוי',
};

export const PAYMENT_LABELS: Record<BillingPaymentMethod, string> = {
  card: 'כרטיס אשראי',
  bank_transfer: 'העברה בנקאית',
  paypal: 'PayPal',
  bit: 'ביט',
  cash: 'מזומן',
  other: 'אחר',
};

export const MODULE_LABELS: Record<ModuleId, string> = {
  crm: 'CRM',
  conversations: 'שיחות',
  knowledge: 'ידע',
  insights: 'תובנות',
  digital_card: 'כרטיס דיגיטלי',
  campaign_manager: 'קמפיינים',
  automation: 'אוטומציה',
  external_ai: 'AI חיצוני',
};

export const INTEGRATION_LABELS: Record<string, string> = {
  google_workspace: 'Google Workspace',
  google_sheets: 'Google Sheets',
  microsoft_365: 'Microsoft 365',
  google_analytics: 'Google Analytics',
  google_business: 'Google Business',
  facebook: 'Facebook',
  instagram: 'Instagram',
  google_ads: 'Google Ads',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  slack: 'Slack',
  zoom: 'Zoom',
};

export const AUDIT_LABELS: Record<AuditAction, string> = {
  'workspace.member.invited': 'חבר הוזמן',
  'workspace.member.invite_revoked': 'הזמנה בוטלה',
  'workspace.member.joined': 'חבר הצטרף',
  'workspace.member.removed': 'חבר הוסר',
  'workspace.member.role_changed': 'תפקיד של חבר השתנה',
  'workspace.owner.transferred': 'הבעלות הועברה',
  'workspace.deactivated': 'הסביבה הושבתה',
  'workspace.left': 'חבר עזב',
  'subscription.plan_changed': 'התוכנית הוחלפה',
  'billing.record_created': 'חיוב נוסף',
  'billing.record_updated': 'חיוב עודכן',
  'billing.record_deleted': 'חיוב נמחק',
  'pricing.plan_created': 'תוכנית נוצרה במחירון',
  'pricing.plan_updated': 'תוכנית עודכנה במחירון',
  'auth.signup': 'הרשמה',
  'auth.password_reset_requested': 'התבקש איפוס סיסמה',
  'auth.password_reset_completed': 'הסיסמה אופסה',
  'auth.email_verified': 'האימייל אומת',
  'connection.connected': 'חיבור נוסף',
  'connection.reconnected': 'חיבור חודש',
  'connection.disconnected': 'חיבור נותק',
  'connection.credentials_refreshed': 'הרשאת חיבור רועננה',
  'connection.failed': 'חיבור נכשל',
};

export const ROLE_OPTIONS: { value: RoleName; label: string }[] = [
  { value: SystemRole.SuperAdmin, label: 'סופר־אדמין' },
  { value: SystemRole.Admin, label: 'מנהל' },
  { value: SystemRole.Member, label: 'חבר' },
  { value: SystemRole.Viewer, label: 'צופה' },
];

export function roleLabel(role: RoleName): string {
  if (role === SystemRole.Owner) return 'בעלים';
  return ROLE_OPTIONS.find((option) => option.value === role)?.label ?? role;
}
