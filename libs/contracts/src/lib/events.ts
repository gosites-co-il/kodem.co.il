import { EventId, WorkspaceId } from './ids';

export type EventType =
  | 'workspace.created'
  | 'workspace.updated'
  | 'lead.created'
  | 'lead.converted'
  | 'lead.stage_changed'
  | 'lead.assigned'
  | 'lead.deleted'
  | 'contact.updated'
  | 'contact.deleted'
  | 'crm.imported'
  | 'task.completed'
  | 'insight.generated'
  | 'recommendation.generated'
  | 'discovery.started'
  | 'discovery.completed'
  | 'asset.discovered'
  | 'asset.processed'
  | 'business.updated'
  | 'setup.preparation.requested'
  | 'connection.connected'
  | 'connection.disconnected'
  | 'connection.expired'
  | 'connection.error'
  | 'connection.reconnected'
  | 'channel.configured'
  | 'channel.disconnected'
  | 'message.received'
  | 'message.sent'
  | 'message.failed'
  | 'agent.enabled'
  | 'agent.disabled'
  | 'conversation.created'
  | 'conversation.updated'
  | 'business_profile.sync.started'
  | 'business_profile.sync.completed'
  | 'business_profile.sync.failed'
  | 'business_profile.field.updated'
  | 'setup.business_search.completed'
  | 'setup.business_candidate.selected';

export type EventStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface KodemEvent<TPayload = Record<string, unknown>> {
  readonly id: EventId;
  readonly type: EventType;
  readonly workspaceId: WorkspaceId;
  readonly payload: TPayload;
  readonly occurredAt: Date;
  readonly immutable: true;
  status?: EventStatus;
  /** How many times processing failed and was put back for a retry. */
  failedAttempts?: number;
}

export interface CreateEventInput<
  TPayload extends Record<string, unknown> = Record<string, unknown>,
> {
  type: EventType;
  workspaceId: WorkspaceId;
  payload: TPayload;
}

export interface EventBus {
  emit<TPayload extends Record<string, unknown>>(
    input: CreateEventInput<TPayload>,
  ): Promise<KodemEvent<TPayload>>;
  subscribe(
    type: string,
    handler: (event: KodemEvent) => Promise<void>,
  ): () => void;
}

export interface EventStore {
  save<TPayload extends Record<string, unknown>>(
    event: KodemEvent<TPayload>,
  ): Promise<KodemEvent<TPayload>>;
  findPending(limit?: number): Promise<KodemEvent[]>;
  markProcessing(id: string): Promise<void>;
  markCompleted(id: string): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
  /** Put the event back in the queue, not to be picked up before `at`. */
  scheduleRetry(id: string, error: string, at: Date): Promise<void>;
  findByWorkspace(workspaceId: string): Promise<KodemEvent[]>;
}
