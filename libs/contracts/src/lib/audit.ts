import type { UserId, WorkspaceId } from './ids';

export type AuditAction =
  | 'workspace.member.invited'
  | 'workspace.member.invite_revoked'
  | 'workspace.member.joined'
  | 'workspace.member.removed'
  | 'workspace.member.role_changed'
  | 'workspace.owner.transferred'
  | 'workspace.deactivated'
  | 'workspace.left'
  | 'subscription.plan_changed'
  | 'billing.record_created'
  | 'billing.record_updated'
  | 'billing.record_deleted'
  | 'pricing.plan_created'
  | 'pricing.plan_updated'
  | 'auth.signup'
  | 'auth.password_reset_requested'
  | 'auth.password_reset_completed'
  | 'auth.email_verified'
  | 'connection.connected'
  | 'connection.reconnected'
  | 'connection.disconnected'
  | 'connection.credentials_refreshed'
  | 'connection.failed';

export interface AuditEvent {
  id: string;
  workspaceId?: WorkspaceId | null;
  actorId?: UserId | null;
  targetId?: string | null;
  action: AuditAction;
  metadata?: Record<string, unknown> | null;
  createdAt: Date;
}

export interface CreateAuditEventInput {
  workspaceId?: WorkspaceId | null;
  actorId?: UserId | null;
  targetId?: string | null;
  action: AuditAction;
  metadata?: Record<string, unknown>;
}
