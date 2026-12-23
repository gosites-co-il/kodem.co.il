export type NotificationType =
  | 'workspace.invite'
  | 'auth.password_reset'
  | 'auth.email_verification'
  | 'auth.signup'
  | 'billing.subscription_changed'
  | 'system.notification';

export type NotificationChannel = 'email' | 'in_app' | 'push' | 'sms' | 'whatsapp';

export type NotificationOutboxStatus =
  | 'pending'
  | 'processing'
  | 'sent'
  | 'failed';

/** What a person reads in a notification. */
export interface NotificationContent {
  paragraphs: string[];
  /** Someone else's words, such as a customer's message. */
  quote?: string;
  action?: { label: string; url: string };
}

export interface NotificationPayload {
  type: NotificationType;
  to: string;
  subject?: string;
  data: Record<string, unknown>;
  /** Without it the raw `data` is sent: internal mail only. */
  content?: NotificationContent;
  workspaceId?: string;
  userId?: string;
}

export interface NotificationOutboxRecord {
  id: string;
  type: NotificationType;
  channel: NotificationChannel;
  payload: NotificationPayload;
  status: NotificationOutboxStatus;
  error?: string | null;
  createdAt: Date;
  processedAt?: Date | null;
}
