import { createId, EventId, WorkspaceId } from './ids';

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
  | 'setup.business_candidate.selected'
  | 'setup.site_crawl.started'
  | 'setup.site_crawl.completed'
  | 'setup.site_crawl.awaiting_approval'
  | 'setup.site_crawl.failed'
  | 'setup.site_crawl.canceled'
  | 'setup.site_page.deleted'
  | 'setup.site_source.deleted'
  | 'setup.site_analysis.completed';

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
  /** How many times a worker stopped in the middle of processing it. */
  interruptions?: number;
  /** A customer message was about to go out in the last attempt, so it may have been sent. */
  sendStarted?: boolean;
}

export interface CreateEventInput<
  TPayload extends Record<string, unknown> = Record<string, unknown>,
> {
  type: EventType;
  workspaceId: WorkspaceId;
  payload: TPayload;
}

/**
 * A new event, not saved yet. Use it with a store that joins a database
 * transaction; everywhere else, emit through the event bus.
 */
export function createEvent<TPayload extends Record<string, unknown>>(
  input: CreateEventInput<TPayload>,
): KodemEvent<TPayload> {
  return {
    id: createId<'EventId'>('evt'),
    type: input.type,
    workspaceId: input.workspaceId,
    payload: input.payload,
    occurredAt: new Date(),
    immutable: true,
    status: 'pending',
  };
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
  /** Take a pending event for processing. False when another worker already took it. */
  claim(id: string): Promise<boolean>;
  /** Sign of life while processing, so the event is not considered interrupted. */
  renewClaim(id: string): Promise<void>;
  /** Record that a customer message is about to go out. */
  markSending(id: string): Promise<void>;
  /** Put events whose worker stopped back in the queue. Returns how many. */
  requeueInterrupted(): Promise<number>;
  markCompleted(id: string): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
  /** Put the event back in the queue, not to be picked up before `at`. */
  scheduleRetry(id: string, error: string, at: Date): Promise<void>;
  findByWorkspace(workspaceId: string): Promise<KodemEvent[]>;
}
