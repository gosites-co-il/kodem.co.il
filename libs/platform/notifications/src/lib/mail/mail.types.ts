import type { NotificationType } from '@kodem/contracts';

export type MailLane = 'system' | 'audit';

export interface MailMessage {
  to: string;
  from: string;
  subject: string;
  text: string;
  html?: string;
  type: NotificationType;
}

export interface MailProvider {
  readonly name: string;
  send(message: MailMessage): Promise<void>;
}

/** Ops alerts (signup, etc.) go via audit lane; everything else is system. */
export function mailLaneFor(type: NotificationType): MailLane {
  return type === 'auth.signup' ? 'audit' : 'system';
}
